// Conversational WhatsApp ordering state machine for Bazm Restaurant (WAHA + n8n + Chatwoot).
//
// Flow:
//   1. Customer messages: "I want to order 2 Chicken Karahi Full"
//   2. Bot matches live MongoDB menu items & portions -> asks "Pickup or Delivery?"
//   3. If Delivery -> asks for delivery address (if Pickup -> skips address)
//   4. Bot shows complete itemized bill (subtotal, delivery fee, cash tax, total) -> asks "Reply YES to confirm"
//   5. On YES -> creates real Order (source: 'whatsapp'), upserts Customer, emits Socket.io event so
//      Manager Orders tab updates in real time, and replies with official RMS-... reference.
const crypto = require('crypto');
const MenuItem = require('../models/MenuItem');
const Order = require('../models/Order');
const Settings = require('../models/Settings');
const { upsertCustomer } = require('../utils/services');
const { emitOrderEvent } = require('./realtime');
const { notifyOrder } = require('../integrations/n8n/notify');
const { chat: customerChat } = require('./chatbot');
const { wantsHumanAgent } = require('./chatwoot');
const { hasAnyLlmKey, hasFallbackKey, callFallbackProviders } = require('./llmFallback');
const { generateOrderBillPdf } = require('./billPdf');

const MANAGEMENT_HANDOFF_RE = /\b(manager|management|owner|supervisor|complaint|complain|refund|wrong\s*order|missing\s*item|speak\s*to\s*(someone|staff|human|agent|manager)|talk\s*to\s*(someone|staff|human|agent|manager)|connect\s*me|real\s*person|live\s*agent|customer\s*support|banda|insaan|malik)\b/i;
const RESUME_BOT_RE = /^(bot|resume\s*bot|start\s*bot)$/i;

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_API_REVISION = '2026-05-20';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const LID_CACHE_TTL_MS = 60 * 60 * 1000;
const lidCache = new Map(); // chatId -> { phone, name, updatedAt }

const SESSION_TTL_MS = 30 * 60 * 1000;
const DEDUP_TTL_MS = 5 * 60 * 1000;
const sessions = new Map(); // sessionKey -> { state, items, orderType, address, name, phone, updatedAt }
const seenMessageIds = new Map(); // messageId -> timestamp
const chatLocks = new Map(); // sessionKey -> Promise tail
const phoneToChatId = new Map(); // normalized phone -> latest WAHA chatId (handles @lid and @c.us)
const mirroredBotMsgIds = new Map(); // chatwoot message id -> timestamp (prevents webhook echo loops)
const mirroredBotSignatures = new Map(); // `${phone}|${text}` -> timestamp (race-safe loop guard)

function isDuplicateMessage(messageId) {
  if (!messageId) return false;
  const now = Date.now();
  // Prune expired entries occasionally
  if (seenMessageIds.size > 500) {
    for (const [k, ts] of seenMessageIds) {
      if (now - ts > DEDUP_TTL_MS) seenMessageIds.delete(k);
    }
  }
  const prev = seenMessageIds.get(messageId);
  if (prev && now - prev < DEDUP_TTL_MS) return true;
  seenMessageIds.set(messageId, now);
  return false;
}

function withChatLock(key, fn) {
  const prev = chatLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const cleanup = next.finally(() => {
    if (chatLocks.get(key) === cleanup) chatLocks.delete(key);
  });
  chatLocks.set(key, cleanup);
  return next;
}

const fmtRs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-PK')}`;
const makeReference = () => {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `RMS-${d}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
};

function normalizePhone(raw) {
  const digits = String(raw || '')
    .replace(/@c\.us$|@s\.whatsapp\.net$|@lid$/i, '')
    .replace(/[^\d+]/g, '');
  if (!digits) return '';
  return digits.startsWith('+') ? digits : `+${digits}`;
}

function isLidValue(raw) {
  return /@lid$/i.test(String(raw || '').trim());
}

// Resolve WhatsApp @lid JIDs to real phone number & pushName via WAHA's local REST API (cached).
async function resolveWahaContact(chatId, from, senderName, sessionName) {
  let phone = !isLidValue(from) ? normalizePhone(from) : '';
  let name = typeof senderName === 'string' ? senderName.trim() : '';

  if (phone && name) return { phone, name };
  if (!chatId || !isLidValue(chatId) || process.env.WHATSAPP_DISABLE_WAHA_LOOKUP === '1') {
    return { phone: phone || normalizePhone(from || chatId), name };
  }

  const wahaSession = sessionName || process.env.WAHA_SESSION || 'default';
  const cacheKey = `${wahaSession}:${chatId}`;
  const cached = lidCache.get(cacheKey);
  if (cached && Date.now() - cached.updatedAt < LID_CACHE_TTL_MS) {
    return {
      phone: phone || cached.phone || normalizePhone(from || chatId),
      name: name || cached.name || '',
    };
  }

  const wahaBase = String(process.env.WAHA_BASE_URL || 'http://localhost:3002').replace(/\/+$/, '');
  const wahaKey = process.env.WAHA_API_KEY || 'bazm-waha-local-key';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(
        `${wahaBase}/api/${encodeURIComponent(wahaSession)}/chats/${encodeURIComponent(chatId)}/messages?limit=5`,
        { headers: { 'X-Api-Key': wahaKey }, signal: controller.signal }
      );
      if (res.ok) {
        const msgs = await res.json().catch(() => []);
        const incoming = Array.isArray(msgs) ? msgs.find((m) => m && m.fromMe === false) : null;
        const altJid = incoming?._data?.key?.remoteJidAlt || incoming?._data?.key?.participantAlt || '';
        const pushName = incoming?._data?.pushName || incoming?._data?.notifyName || '';
        const resolvedPhone = altJid && !isLidValue(altJid) ? normalizePhone(altJid) : '';
        if (resolvedPhone || pushName) {
          lidCache.set(cacheKey, { phone: resolvedPhone, name: pushName, updatedAt: Date.now() });
          if (!phone && resolvedPhone) phone = resolvedPhone;
          if (!name && pushName) name = pushName;
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.warn('[whatsapp] WAHA LID lookup skipped:', err.message);
  }

  return { phone: phone || normalizePhone(from || chatId), name };
}

const ORDER_PARSE_SCHEMA = {
  type: 'object',
  properties: {
    intent: {
      type: 'string',
      enum: ['order', 'add_items', 'set_type', 'set_address', 'confirm', 'cancel', 'menu', 'question', 'greeting'],
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          menuIndex: { type: 'integer' },
          portion: { type: 'string' },
          quantity: { type: 'integer' },
        },
        required: ['menuIndex', 'quantity'],
      },
    },
    orderType: { type: 'string', enum: ['pickup', 'delivery', ''] },
    address: { type: 'string' },
    reply: { type: 'string' },
  },
  required: ['intent', 'items', 'orderType', 'address', 'reply'],
};

function extractGeminiText(payload) {
  if (typeof payload?.output_text === 'string' && payload.output_text.trim()) return payload.output_text;
  const steps = Array.isArray(payload?.steps) ? payload.steps : Array.isArray(payload?.outputs) ? payload.outputs : [];
  const texts = [];
  for (const step of steps) {
    if (step?.type && step.type !== 'model_output' && step.type !== 'text') continue;
    if (typeof step?.text === 'string') texts.push(step.text);
    for (const c of Array.isArray(step?.content) ? step.content : []) {
      if (c?.type === 'text' && typeof c.text === 'string') texts.push(c.text);
    }
  }
  return texts.join('');
}

// Use Gemini 3.5 Flash-Lite (+ Groq/OpenRouter/Cohere fallback) to parse natural English / Roman Urdu / typos.
async function parseWhatsAppIntentWithAI({ text, session, menu }) {
  if (process.env.WHATSAPP_DISABLE_AI === '1' || !hasAnyLlmKey() || !menu.length) return null;

  const compactMenu = menu.map((m, idx) => ({
    i: idx + 1,
    name: m.name,
    price: m.price,
    ...(Array.isArray(m.portions) && m.portions.length
      ? { portions: m.portions.map((p) => `${p.label} (Rs.${p.price})`) }
      : {}),
  }));

  const system = [
    'You are the order-understanding engine for Bazm Restaurant on WhatsApp.',
    'Understand English, Roman Urdu (e.g. "2 full chicken karahi aur 4 naan bhej do"), Urdu script, and minor spelling typos.',
    'Match requested dishes ONLY to items in MENU by their integer index "i". Never invent menu items.',
    'For items with portions, pick the matching portion label from MENU (or leave portion empty to default to first portion).',
    'Set intent:',
    '- "order": customer is ordering dishes (or starting an order). Put matched items in items[]. Also extract orderType ("pickup"/"delivery") and address if provided in the same message.',
    '- "add_items": customer already has an active order session and wants to add more dishes.',
    '- "set_type": customer is choosing pickup or delivery (and optionally giving address).',
    '- "set_address": customer is providing their delivery address.',
    '- "confirm": customer is confirming the order (yes, ok, haan, ji, done, confirm, place it).',
    '- "cancel": customer wants to cancel (no, cancel, nahi, stop).',
    '- "menu": customer is asking to see the menu, dish list, or prices.',
    '- "question": restaurant timings/tracking/delivery areas/FAQ question.',
    '- "greeting": simple hi/hello/salam.',
    'Always include a short friendly "reply" string (used if intent is greeting/question/clarification).',
  ].join('\n');

  const prompt = JSON.stringify({
    currentState: session ? session.state : 'idle',
    currentItems: session?.items?.map((it) => `${it.quantity}x ${it.name}${it.portion ? ` (${it.portion})` : ''}`) || [],
    currentOrderType: session?.orderType || null,
    MENU: compactMenu,
    customerMessage: text,
  });

  // 1. Try Gemini first
  if (process.env.GEMINI_API_KEY) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Number(process.env.GEMINI_TIMEOUT_MS) || 12000);
    try {
      const res = await fetch(GEMINI_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': process.env.GEMINI_API_KEY,
          'Api-Revision': GEMINI_API_REVISION,
        },
        body: JSON.stringify({
          model: GEMINI_MODEL,
          store: false,
          system_instruction: system,
          input: prompt,
          response_format: { type: 'text', mime_type: 'application/json', schema: ORDER_PARSE_SCHEMA },
          generation_config: { max_output_tokens: 600 },
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (res.ok) {
        const raw = extractGeminiText(payload).trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.intent === 'string') return parsed;
      } else {
        console.warn(`[whatsapp-ai] Gemini HTTP ${res.status}:`, payload?.error?.message || 'failed');
      }
    } catch (err) {
      console.warn('[whatsapp-ai] Gemini failed:', err.message);
    } finally {
      clearTimeout(timer);
    }
  }

  // 2. Fallback to Groq -> OpenRouter -> Cohere
  if (hasFallbackKey()) {
    try {
      const { parsed } = await callFallbackProviders({
        system,
        prompt,
        schema: ORDER_PARSE_SCHEMA,
        maxTokens: 600,
      });
      if (parsed && typeof parsed.intent === 'string') return parsed;
    } catch (err) {
      console.warn('[whatsapp-ai] Fallback providers failed:', err.message);
    }
  }

  return null;
}

function materializeAiItems(aiItems, menu) {
  if (!Array.isArray(aiItems) || !aiItems.length) return [];
  const out = [];
  for (const row of aiItems) {
    const idx = Number(row?.menuIndex) - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= menu.length) continue;
    const item = menu[idx];
    const qty = Math.max(1, Math.min(20, Math.round(Number(row?.quantity) || 1)));
    let portion;
    let unitPrice = Number(item.price) || 0;
    if (Array.isArray(item.portions) && item.portions.length > 0) {
      const reqP = norm(row?.portion || '');
      const matched = reqP
        ? item.portions.find((p) => {
            const pNorm = norm(p.label);
            return pNorm === reqP || pNorm.includes(reqP) || reqP.includes(pNorm.split(' ')[0]);
          })
        : null;
      const chosen = matched || item.portions[0];
      portion = chosen.label;
      unitPrice = Number(chosen.price) || unitPrice;
    }
    out.push({
      menuItem: item._id,
      name: item.name,
      ...(portion && { portion }),
      addons: [],
      price: unitPrice,
      quantity: qty,
    });
  }
  return out;
}

function mergeOrderItems(existing, additions) {
  const merged = existing.map((x) => ({ ...x }));
  for (const add of additions) {
    const found = merged.find(
      (x) => String(x.menuItem) === String(add.menuItem) && (x.portion || '') === (add.portion || '')
    );
    if (found) found.quantity = Math.min(20, found.quantity + add.quantity);
    else merged.push({ ...add });
  }
  return merged;
}

function getSession(phone) {
  const s = sessions.get(phone);
  if (!s) return null;
  if (Date.now() - s.updatedAt > SESSION_TTL_MS) {
    sessions.delete(phone);
    return null;
  }
  return s;
}

function setSession(phone, data) {
  sessions.set(phone, { ...data, updatedAt: Date.now() });
}

function clearSession(phone) {
  sessions.delete(phone);
}

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const ORDER_INTENT_RE = /\b(order|mangwa|mangwana|chahiye|chahye|send|buy|want\s+to\s+order|i\s+want|place\s+order|add|bhej\s*do)\b/i;
const CANCEL_RE = /^\s*(cancel|stop|exit|quit|reset|nahi|nahin|no)\b/i;
const YES_RE = /^\s*(yes|y|yeah|yep|confirm|confirmed|ok|okay|sure|haan|han|ji|done|place)\b/i;
const PICKUP_RE = /\b(pickup|pick\s*up|takeaway|take\s*away|self)\b/i;
const DELIVERY_RE = /\b(delivery|deliver|home\s*delivery|bhej|ghar)\b/i;
const MENU_RE = /\b(menu|price\s*list|dishes|items\s*list|food\s*list|kya\s+kya\s+hai|kya\s+milta|what\s+do\s+you\s+(have|serve))\b/i;

function formatFullMenu(menu) {
  if (!menu.length) return 'Our menu is currently being updated. Please check back shortly!';
  const byCat = new Map();
  for (const item of menu) {
    const catName = item.category?.name || 'Menu';
    if (!byCat.has(catName)) byCat.set(catName, []);
    byCat.get(catName).push(item);
  }
  const sections = ['*Bazm Restaurant — Menu*', ''];
  for (const [catName, items] of byCat) {
    sections.push(`*${catName}*`);
    for (const item of items) {
      if (Array.isArray(item.portions) && item.portions.length > 0) {
        const pList = item.portions.map((p) => `${p.label}: ${fmtRs(p.price)}`).join(' | ');
        sections.push(`• ${item.name} (${pList})`);
      } else {
        sections.push(`• ${item.name} — ${fmtRs(item.price)}`);
      }
    }
    sections.push('');
  }
  sections.push('To order, just reply with the dish name and quantity (e.g. *"2 Chicken Karahi Full and 1 Mint Lemonade"*).');
  return sections.join('\n');
}

// Parse items + quantities + optional portions from customer text against live menu.
function extractOrderItems(text, menu) {
  const clean = norm(text);
  if (!clean) return [];

  // Sort longest dish names first so "Chicken Karahi" matches before "Chicken"
  const sorted = [...menu].sort((a, b) => b.name.length - a.name.length);
  const found = [];
  let remaining = ` ${clean} `;

  for (const item of sorted) {
    const itemNorm = norm(item.name);
    if (!itemNorm || itemNorm.length < 3) continue;

    // Match full dish name or strong multi-word substring
    let matchIdx = remaining.indexOf(` ${itemNorm} `);
    if (matchIdx === -1) {
      const words = itemNorm.split(' ').filter((w) => w.length >= 3);
      if (words.length >= 2 && words.every((w) => remaining.includes(` ${w} `))) {
        matchIdx = remaining.indexOf(` ${words[0]} `);
      }
    }
    if (matchIdx === -1) continue;

    // Look for quantity right before the dish name (e.g. "2 chicken karahi" or "x2")
    const before = remaining.slice(Math.max(0, matchIdx - 16), matchIdx).trim();
    const after = remaining.slice(matchIdx, Math.min(remaining.length, matchIdx + itemNorm.length + 28));
    let qty = 1;
    const qtyBefore = before.match(/(?:^|\s)(\d{1,2})\s*x?$/i);
    const qtyAfter = after.match(/(?:x|\*)\s*(\d{1,2})\b/i);
    if (qtyBefore) qty = Math.max(1, Math.min(20, Number(qtyBefore[1])));
    else if (qtyAfter) qty = Math.max(1, Math.min(20, Number(qtyAfter[1])));

    // Resolve portion if item has portions
    let portion = undefined;
    let unitPrice = Number(item.price) || 0;
    if (Array.isArray(item.portions) && item.portions.length > 0) {
      const matchedPortion = item.portions.find((p) => {
        const pNorm = norm(p.label);
        const firstWord = pNorm.split(' ')[0];
        return clean.includes(pNorm) || (firstWord.length >= 3 && new RegExp(`\\b${firstWord}\\b`, 'i').test(clean));
      });
      const chosen = matchedPortion || item.portions[0];
      portion = chosen.label;
      unitPrice = Number(chosen.price) || unitPrice;
    }

    found.push({
      menuItem: item._id,
      name: item.name,
      ...(portion && { portion }),
      addons: [],
      price: unitPrice,
      quantity: qty,
    });

    // Remove matched dish phrase so sub-phrases don't double-match
    remaining = remaining.replace(` ${itemNorm} `, ' ');
  }

  return found;
}

function buildConfirmationMessage(session, settings) {
  const subtotal = session.items.reduce((s, l) => s + l.price * l.quantity, 0);
  const deliveryFee = session.orderType === 'delivery' ? (settings?.deliveryFee || 0) : 0;
  const taxRate = settings?.tax?.cash || 0;
  const taxAmount = Math.round((subtotal * taxRate) / 100);
  const total = subtotal + deliveryFee + taxAmount;

  const lines = session.items.map(
    (l) => `• ${l.quantity} x ${l.name}${l.portion ? ` (${l.portion})` : ''} — ${fmtRs(l.price * l.quantity)}`
  );

  const parts = [
    'Please confirm your order details:',
    '',
    ...lines,
    '',
    `Subtotal: ${fmtRs(subtotal)}`,
    ...(deliveryFee > 0 ? [`Delivery Fee: ${fmtRs(deliveryFee)}`] : []),
    ...(taxAmount > 0 ? [`Tax (${taxRate}% Cash): ${fmtRs(taxAmount)}`] : []),
    `Grand Total: ${fmtRs(total)}`,
    `Order Type: ${session.orderType === 'delivery' ? 'Delivery' : 'Pickup'}`,
    ...(session.orderType === 'delivery' ? [`Address: ${session.address}`] : []),
    `Phone: ${session.phone}`,
    '',
    'Reply *YES* to place this order, or *NO* to cancel.',
  ];
  return parts.join('\n');
}

// Send the official order Bill PDF to the customer via WAHA (non-blocking)
async function sendBillPdfViaWaha({ chatId, sessionName, order, settings }) {
  if (!chatId || process.env.WHATSAPP_DISABLE_WAHA_LOOKUP === '1') return false;
  const wahaBase = String(process.env.WAHA_BASE_URL || 'http://localhost:3002').replace(/\/+$/, '');
  const wahaKey = process.env.WAHA_API_KEY || 'bazm-waha-local-key';
  const wahaSession = sessionName || process.env.WAHA_SESSION || 'default';
  try {
    const pdfBuffer = await generateOrderBillPdf(order, settings);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(`${wahaBase}/api/sendFile`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': wahaKey },
        body: JSON.stringify({
          session: wahaSession,
          chatId,
          file: {
            mimetype: 'application/pdf',
            filename: `${order.reference}-Bill.pdf`,
            data: pdfBuffer.toString('base64'),
          },
          caption: `Official Bill — ${order.reference}`,
        }),
      });
      if (!res.ok) {
        console.warn(`[whatsapp] sendFile HTTP ${res.status}`);
        return false;
      }
      return true;
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.warn('[whatsapp] Bill PDF send failed:', err.message);
    return false;
  }
}

// Optional: mirror WhatsApp message + reply into Chatwoot API Inbox (non-blocking)
async function mirrorToChatwoot({ phone, name, incomingText, replyText, handoff = false }) {
  const baseUrl = String(process.env.CHATWOOT_BASE_URL || 'http://localhost:3001').replace(/\/+$/, '');
  const apiToken = process.env.CHATWOOT_API_TOKEN;
  const inboxId = Number(process.env.CHATWOOT_WHATSAPP_INBOX_ID);
  const accountId = Number(process.env.CHATWOOT_ACCOUNT_ID) || 1;
  if (!apiToken || !inboxId) return false;

  const headers = { 'Content-Type': 'application/json', api_access_token: apiToken };
  try {
    // 1. Find or create contact by phone
    const searchRes = await fetch(`${baseUrl}/api/v1/accounts/${accountId}/contacts/search?q=${encodeURIComponent(phone)}`, { headers });
    const searchData = await searchRes.json().catch(() => ({}));
    let contact = (searchData.payload || []).find((c) => c.phone_number === phone) || (searchData.payload || [])[0];

    if (!contact) {
      const createRes = await fetch(`${baseUrl}/api/v1/accounts/${accountId}/contacts`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ inbox_id: inboxId, name: name || phone, phone_number: phone }),
      });
      const created = await createRes.json().catch(() => ({}));
      contact = created?.payload?.contact;
    }
    if (!contact?.id) return false;

    // 2. Find open/pending conversation in WhatsApp inbox or create one
    const convsRes = await fetch(`${baseUrl}/api/v1/accounts/${accountId}/contacts/${contact.id}/conversations`, { headers });
    const convsData = await convsRes.json().catch(() => ({}));
    let conv = (convsData.payload || []).find((c) => c.inbox_id === inboxId && c.status !== 'resolved');

    if (!conv) {
      const contactInbox = (contact.contact_inboxes || []).find((ci) => ci.inbox?.id === inboxId);
      const sourceId = contactInbox?.source_id || `wa-${phone.replace(/[^\d]/g, '')}`;
      const newConvRes = await fetch(`${baseUrl}/api/v1/accounts/${accountId}/conversations`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ source_id: sourceId, inbox_id: inboxId, contact_id: contact.id }),
      });
      conv = await newConvRes.json().catch(() => ({}));
    }
    if (!conv?.id) return false;

    // 3. Post incoming customer message + outgoing bot reply (if any)
    await fetch(`${baseUrl}/api/v1/accounts/${accountId}/conversations/${conv.id}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ content: incomingText, message_type: 'incoming', private: false }),
    });
    if (replyText) {
      const sig = `${phone}|${replyText.trim()}`;
      mirroredBotSignatures.set(sig, Date.now());
      const outRes = await fetch(`${baseUrl}/api/v1/accounts/${accountId}/conversations/${conv.id}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          content: replyText,
          message_type: 'outgoing',
          private: false,
          content_attributes: { from_bazm_bot: true },
        }),
      });
      const outData = await outRes.json().catch(() => ({}));
      if (outData?.id) mirroredBotMsgIds.set(String(outData.id), Date.now());
    }
    if (handoff) {
      await fetch(`${baseUrl}/api/v1/accounts/${accountId}/conversations/${conv.id}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          content: 'Management / human handoff requested on WhatsApp. Automated bot is paused for this chat.',
          message_type: 'outgoing',
          private: true,
        }),
      });
      await fetch(`${baseUrl}/api/v1/accounts/${accountId}/conversations/${conv.id}/toggle_status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: 'open' }),
      });
    }
    return true;
  } catch (err) {
    console.warn('[whatsapp] Chatwoot mirror failed:', err.message);
    return false;
  }
}

async function handleWhatsAppMessage({ sessionName, chatId, from, senderName, text, messageId } = {}) {
  const wahaSession = String(sessionName || process.env.WAHA_SESSION || 'default').trim() || 'default';
  const resolved = await resolveWahaContact(chatId, from, senderName, wahaSession);
  const phone = resolved.phone;
  const sessionKey = `${wahaSession}:${String(chatId || phone || '').trim()}`;
  if (phone && chatId) phoneToChatId.set(phone, { chatId: String(chatId), sessionName: wahaSession });
  const cleanText = String(text || '').trim();
  if (!phone || !cleanText) {
    return { reply: 'Please send a valid message.', state: 'idle' };
  }

  // Deduplicate repeated WAHA/n8n webhook deliveries for the same WhatsApp message ID
  if (messageId && isDuplicateMessage(`${wahaSession}:${String(messageId)}`)) {
    const existing = getSession(sessionKey);
    return { reply: '', ignored: true, state: existing ? existing.state : 'idle' };
  }

  return withChatLock(sessionKey, async () => {
    const name = resolved.name || `WhatsApp Customer (${phone.slice(-4)})`;
    const [menu, settings] = await Promise.all([
      MenuItem.find({ isAvailable: true }).populate('category', 'name').sort('name'),
      Settings.get(),
    ]);

    let session = getSession(sessionKey);
    let reply = '';
    let placedOrder = null;
    let handoffTriggered = false;

    // Update session phone/name if newly resolved from WAHA
    if (session) {
      session.phone = phone;
      if (resolved.name) session.name = resolved.name;
    }

    // If chat is currently handed over to management/human, keep bot silent (still mirror to Chatwoot)
    // unless the customer explicitly replies "BOT" to resume automated ordering.
    if (session?.state === 'human_handoff') {
      if (RESUME_BOT_RE.test(cleanText)) {
        clearSession(sessionKey);
        const resumedReply = 'Automated ordering assistant is back! How can I help you today?';
        mirrorToChatwoot({ phone, name, incomingText: cleanText, replyText: resumedReply, handoff: false }).catch(() => {});
        return { reply: resumedReply, state: 'idle' };
      }
      mirrorToChatwoot({ phone, name, incomingText: cleanText, replyText: '', handoff: false }).catch(() => {});
      return { reply: '', state: 'human_handoff', handedOff: true };
    }

    // Management / human handoff -> pause bot and hand over to management in this chat & Chatwoot
    if (wantsHumanAgent(cleanText) || MANAGEMENT_HANDOFF_RE.test(cleanText)) {
      setSession(sessionKey, { state: 'human_handoff', phone, name, items: [], orderType: null, address: '' });
      handoffTriggered = true;
      reply =
        "I'm handing this conversation over to our management team right now. A team member will reply to you directly in this chat shortly.\n\n(If you want to return to the automated ordering assistant later, reply *BOT*.)";
      mirrorToChatwoot({ phone, name, incomingText: cleanText, replyText: reply, handoff: true }).catch(() => {});
      return { reply, state: 'human_handoff', handedOff: true };
    }

    // Fast-path unambiguous single-step responses so confirmations are instant
    const isFastCancel = Boolean(session && CANCEL_RE.test(cleanText));
    const isFastMenu = Boolean(MENU_RE.test(cleanText) && !ORDER_INTENT_RE.test(cleanText) && !/\d/.test(cleanText));
    const isFastYes = Boolean(session?.state === 'awaiting_confirm' && YES_RE.test(cleanText));
    const isFastType = Boolean(
      session?.state === 'awaiting_type' &&
      cleanText.length <= 24 &&
      (PICKUP_RE.test(cleanText) || DELIVERY_RE.test(cleanText))
    );
    const isFastAddress = Boolean(
      session?.state === 'awaiting_address' &&
      cleanText.length >= 6 &&
      !CANCEL_RE.test(cleanText)
    );

    // Call Gemini (+ fallbacks) for natural-language ordering, typos, Roman Urdu, adding items, or one-shot orders
    const aiParsed =
      !isFastCancel && !isFastMenu && !isFastYes && !isFastType && !isFastAddress
        ? await parseWhatsAppIntentWithAI({ text: cleanText, session, menu })
        : null;
    const aiItems = aiParsed ? materializeAiItems(aiParsed.items, menu) : [];

    // Allow viewing the full formatted menu at any time (without losing an active order)
    if (isFastMenu || aiParsed?.intent === 'menu') {
      reply = formatFullMenu(menu);
    } else if (isFastCancel || (session && aiParsed?.intent === 'cancel')) {
      clearSession(sessionKey);
      reply = 'Your order has been cancelled. Let me know anytime if you would like to order from Bazm!';
    } else if (session?.state === 'awaiting_confirm') {
      if (isFastYes || aiParsed?.intent === 'confirm') {
        // Clear session immediately so no concurrent or retry request can place a duplicate order
        const confirmed = { ...session };
        clearSession(sessionKey);

        const subtotal = confirmed.items.reduce((s, l) => s + l.price * l.quantity, 0);
        const deliveryFee = confirmed.orderType === 'delivery' ? (settings?.deliveryFee || 0) : 0;
        const taxRate = settings?.tax?.cash || 0;
        const taxAmount = Math.round((subtotal * taxRate) / 100);
        const total = subtotal + deliveryFee + taxAmount;

        placedOrder = await Order.create({
          reference: makeReference(),
          source: 'whatsapp',
          ...(chatId && { whatsappChatId: chatId }),
          whatsappSession: wahaSession,
          orderType: confirmed.orderType,
          customer: {
            name: confirmed.name,
            phone: confirmed.phone,
            ...(confirmed.orderType === 'delivery' && { address: confirmed.address }),
          },
          items: confirmed.items,
          subtotal,
          deliveryFee,
          taxRate,
          taxAmount,
          total,
          status: 'pending',
          payment: { method: 'cash', status: 'unpaid' },
        });

        await upsertCustomer(placedOrder.customer);
        notifyOrder(placedOrder, 'order.created');
        emitOrderEvent('created', placedOrder);

        const clientUrl = String(process.env.CLIENT_URL || 'http://localhost:3000').split(',')[0].trim().replace(/\/+$/, '');
        reply = [
          `Thank you, ${placedOrder.customer.name}! Your order has been received.`,
          `Order Reference: *${placedOrder.reference}*`,
          `Order Type: ${placedOrder.orderType === 'delivery' ? 'Delivery' : 'Pickup'}`,
          ...(placedOrder.customer.address ? [`Address: ${placedOrder.customer.address}`] : []),
          `Grand Total: *${fmtRs(placedOrder.total)}* (Cash)`,
          `Track live status: ${clientUrl}/track/${placedOrder.reference}`,
          '',
          'Your official Bill PDF will be sent here as soon as our restaurant confirms your order.',
        ].join('\n');
      } else if (aiItems.length > 0 && (aiParsed?.intent === 'add_items' || aiParsed?.intent === 'order')) {
        session.items = mergeOrderItems(session.items, aiItems);
        setSession(sessionKey, session);
        reply = buildConfirmationMessage(session, settings);
      } else {
        reply = 'Please reply *YES* to confirm and place your order, or *NO* to cancel.';
      }
    } else if (session?.state === 'awaiting_address') {
      const extractedAddr = (aiParsed?.address || cleanText).trim();
      if (aiItems.length > 0 && aiParsed?.intent === 'add_items') {
        session.items = mergeOrderItems(session.items, aiItems);
        setSession(sessionKey, session);
        reply = 'Added to your order! Please share your complete *delivery address* (house/flat #, street, and area).';
      } else if (extractedAddr.length < 6) {
        reply = 'Please enter a more complete delivery address (house/flat number, street, and area).';
      } else {
        session.address = extractedAddr.slice(0, 300);
        session.state = 'awaiting_confirm';
        setSession(sessionKey, session);
        reply = buildConfirmationMessage(session, settings);
      }
    } else if (session?.state === 'awaiting_type') {
      const aiType = aiParsed?.orderType === 'pickup' || aiParsed?.orderType === 'delivery' ? aiParsed.orderType : null;
      if (aiItems.length > 0 && aiParsed?.intent === 'add_items') {
        session.items = mergeOrderItems(session.items, aiItems);
        setSession(sessionKey, session);
        const summary = session.items
          .map((l) => `• ${l.quantity} x ${l.name}${l.portion ? ` (${l.portion})` : ''} — ${fmtRs(l.price * l.quantity)}`)
          .join('\n');
        reply = [`Updated your order:`, summary, '', 'Would you like *Pickup* or *Delivery*?'].join('\n');
      } else if (PICKUP_RE.test(cleanText) || aiType === 'pickup') {
        session.orderType = 'pickup';
        session.state = 'awaiting_confirm';
        setSession(sessionKey, session);
        reply = buildConfirmationMessage(session, settings);
      } else if (DELIVERY_RE.test(cleanText) || aiType === 'delivery') {
        session.orderType = 'delivery';
        const inlineAddr = (aiParsed?.address || '').trim();
        if (inlineAddr.length >= 6) {
          session.address = inlineAddr.slice(0, 300);
          session.state = 'awaiting_confirm';
          setSession(sessionKey, session);
          reply = buildConfirmationMessage(session, settings);
        } else {
          session.state = 'awaiting_address';
          setSession(sessionKey, session);
          reply = 'Great! Please share your complete *delivery address* (house/flat #, street, and area).';
        }
      } else {
        reply = 'Please reply *Pickup* or *Delivery* (or reply *Cancel* to start over).';
      }
    } else {
      // State is idle or awaiting_items: prefer Gemini-parsed items, fall back to regex matcher
      const regexMatched = extractOrderItems(cleanText, menu);
      const matched = aiItems.length > 0 ? aiItems : regexMatched;
      const isOrderIntent =
        aiParsed?.intent === 'order' ||
        aiParsed?.intent === 'add_items' ||
        session?.state === 'awaiting_items' ||
        ORDER_INTENT_RE.test(cleanText) ||
        /\d/.test(cleanText) ||
        cleanText.length <= 60;

      if (matched.length > 0 && isOrderIntent) {
        const inlineType =
          aiParsed?.orderType === 'pickup' || aiParsed?.orderType === 'delivery'
            ? aiParsed.orderType
            : PICKUP_RE.test(cleanText)
            ? 'pickup'
            : DELIVERY_RE.test(cleanText)
            ? 'delivery'
            : null;
        const inlineAddr = (aiParsed?.address || '').trim();

        const nextSession = {
          state: 'awaiting_type',
          phone,
          name,
          items: matched,
          orderType: inlineType,
          address: inlineAddr.length >= 6 ? inlineAddr.slice(0, 300) : '',
        };

        if (inlineType === 'pickup' || (inlineType === 'delivery' && nextSession.address)) {
          nextSession.state = 'awaiting_confirm';
          setSession(sessionKey, nextSession);
          reply = buildConfirmationMessage(nextSession, settings);
        } else if (inlineType === 'delivery') {
          nextSession.state = 'awaiting_address';
          setSession(sessionKey, nextSession);
          const summary = matched.map((l) => `• ${l.quantity} x ${l.name}${l.portion ? ` (${l.portion})` : ''} — ${fmtRs(l.price * l.quantity)}`).join('\n');
          reply = [
            `Got it! Here's what I added for you:`,
            summary,
            '',
            'Please share your complete *delivery address* (house/flat #, street, and area).',
          ].join('\n');
        } else {
          setSession(sessionKey, nextSession);
          const summary = matched.map((l) => `• ${l.quantity} x ${l.name}${l.portion ? ` (${l.portion})` : ''} — ${fmtRs(l.price * l.quantity)}`).join('\n');
          const sub = matched.reduce((s, l) => s + l.price * l.quantity, 0);
          reply = [
            `Got it! Here's what I added for you:`,
            summary,
            `Items Subtotal: ${fmtRs(sub)}`,
            '',
            'Would you like *Pickup* or *Delivery*?',
          ].join('\n');
        }
      } else if (aiParsed?.intent === 'order' || ORDER_INTENT_RE.test(cleanText)) {
        setSession(sessionKey, { state: 'awaiting_items', phone, name, items: [], orderType: null, address: '' });
        const sample = menu.slice(0, 6).map((m) => `• ${m.name} (${fmtRs(m.portions?.length ? Math.min(...m.portions.map((p) => p.price)) : m.price)})`).join('\n');
        reply = [
          "Sure! What would you like to order? Here are some popular dishes:",
          sample,
          '',
          'Reply with the dish name and quantity (for example: "2 Chicken Karahi Full").',
        ].join('\n');
      } else if (aiParsed?.intent === 'greeting' && aiParsed?.reply) {
        reply = aiParsed.reply;
      } else {
        // General menu/FAQ/tracking question -> reuse Bazm Assistant AI chatbot
        const ai = await customerChat({ message: cleanText, history: [], cart: [] });
        reply = ai.reply;
      }
    }

    // Mirror to Chatwoot WhatsApp inbox in the background if configured
    mirrorToChatwoot({ phone, name, incomingText: cleanText, replyText: reply, handoff: handoffTriggered }).catch(() => {});

    const current = getSession(sessionKey);
    return {
      reply,
      state: current ? current.state : 'idle',
      ...(placedOrder && {
        orderReference: placedOrder.reference,
        orderId: String(placedOrder._id),
        total: placedOrder.total,
      }),
    };
  });
}

// Send a plain text message to WhatsApp via WAHA (used when human agent replies in Chatwoot)
async function sendTextViaWaha({ chatId, sessionName, text }) {
  if (!chatId || !text || process.env.WHATSAPP_DISABLE_WAHA_LOOKUP === '1') return false;
  const wahaBase = String(process.env.WAHA_BASE_URL || 'http://localhost:3002').replace(/\/+$/, '');
  const wahaKey = process.env.WAHA_API_KEY || 'bazm-waha-local-key';
  const wahaSession = sessionName || process.env.WAHA_SESSION || 'default';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${wahaBase}/api/sendText`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': wahaKey },
      body: JSON.stringify({ session: wahaSession, chatId, text }),
    });
    if (!res.ok) {
      console.warn(`[whatsapp] sendText HTTP ${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[whatsapp] sendText failed:', err.message);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Handle outgoing human-agent reply from Chatwoot Bazm WhatsApp API Inbox -> forward to WAHA
async function handleChatwootOutbound(payload) {
  if (!payload || payload.event !== 'message_created') return { handled: false, reason: 'not_message_created' };
  const isOutgoing = payload.message_type === 'outgoing' || payload.message_type === 1;
  if (!isOutgoing || payload.private) return { handled: false, reason: 'not_public_outgoing' };
  if (payload.content_attributes?.from_bazm_bot) return { handled: false, reason: 'bot_echo_attr' };

  const msgId = payload.id ? String(payload.id) : '';
  if (msgId && mirroredBotMsgIds.has(msgId)) return { handled: false, reason: 'bot_echo_id' };

  const text = String(payload.content || '').trim();
  if (!text) return { handled: false, reason: 'empty_content' };

  const rawPhone =
    payload.conversation?.meta?.sender?.phone_number ||
    payload.conversation?.contact_inbox?.source_id?.replace(/^wa-/, '') ||
    '';
  const phone = normalizePhone(rawPhone);
  if (!phone) return { handled: false, reason: 'no_phone' };

  // Race-safe echo guard in case webhook arrives before POST /messages response returned msgId
  const sig = `${phone}|${text}`;
  const sigAt = mirroredBotSignatures.get(sig);
  if (sigAt && Date.now() - sigAt < 30000) {
    mirroredBotSignatures.delete(sig);
    return { handled: false, reason: 'bot_echo_sig' };
  }

  const mapped = phoneToChatId.get(phone);
  const chatId = (typeof mapped === 'string' ? mapped : mapped?.chatId) || `${phone.replace(/[^\d]/g, '')}@c.us`;
  const wahaSession = (typeof mapped === 'object' && mapped?.sessionName) || process.env.WAHA_SESSION || 'default';
  const sent = await sendTextViaWaha({ chatId, sessionName: wahaSession, text });
  if (sent) {
    // Pause automated bot for this chat while the human agent is actively replying
    const sessionKey = `${wahaSession}:${chatId}`;
    const existing = getSession(sessionKey);
    setSession(sessionKey, {
      state: 'human_handoff',
      phone,
      name: existing?.name || payload.conversation?.meta?.sender?.name || '',
      items: [],
      orderType: null,
      address: '',
    });
  }
  return { handled: sent, chatId, session: wahaSession, phone };
}

module.exports = {
  handleWhatsAppMessage,
  handleChatwootOutbound,
  extractOrderItems,
  normalizePhone,
  sendBillPdfViaWaha,
  sendTextViaWaha,
  _internal: { sessions, clearSession },
};
