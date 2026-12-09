// Chatwoot Agent Bot bridge for Bazm Assistant.
//
// Flow:
//   Chatwoot (Agent Bot webhook) -> POST /api/chatwoot/webhook -> chatbot.chat() (Gemini 3.5 Flash-Lite)
//   -> POST /api/v1/accounts/:accountId/conversations/:conversationId/messages
//
// Human handoff:
//   Conversations assigned to a Chatwoot Agent Bot start in `pending` status. This service ONLY
//   auto-replies while status === 'pending'. When the customer asks for a human/agent/manager (or
//   staff opens/claims the conversation in Chatwoot), status becomes `open` and the bot stays silent.
const crypto = require('crypto');
const { chat } = require('./chatbot');

const MAX_MESSAGE_LEN = 500;
const MAX_HISTORY_TURNS = 8;
const HISTORY_TTL_MS = 30 * 60 * 1000;
const MAX_CACHED_CONVOS = 500;
const CHATWOOT_TIMEOUT_MS = 10000;

// In-memory conversation history per Chatwoot conversationId (Agent Bot tokens in Chatwoot are
// scoped to posting messages and toggling status, and typically cannot read message history).
const historyStore = new Map();

const HUMAN_HANDOFF_RE =
  /\b(?:talk|speak|chat|connect|transfer|hand\s*over|switch)\b.{0,30}\b(?:human|agent|person|representative|manager|staff|someone|support)\b|\b(?:human\s+agent|live\s+agent|real\s+person|live\s+support|customer\s+support)\b|\b(?:insaan|insan|banda|banday|bande|kisi\s+se\s+baat|real\s+banda|staff\s+se|manager\s+se|agent\s+se)\b|^\s*(?:human|agent|manager|staff|representative)\s*[!?.]*\s*$/i;

const ROMAN_URDU_HINT_RE = /\b(?:insaan|insan|banda|banday|bande|baat|karna|karni|karo|karain|chahiye|hai|hain|mera|meri|se)\b/i;

const STATUS_LABEL = {
  pending: 'Received',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  ready: 'Ready',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const DELIVERY_LABEL = {
  unassigned: 'Awaiting rider',
  assigned: 'Rider assigned',
  picked_up: 'Out for delivery',
  delivered: 'Delivered',
};

const fmtRs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-PK')}`;

function getBaseUrl() {
  return String(process.env.CHATWOOT_BASE_URL || 'http://localhost:3001').replace(/\/+$/, '');
}

function getClientBaseUrl() {
  const first = String(process.env.CLIENT_URL || 'http://localhost:3000').split(',')[0].trim();
  return first.replace(/\/+$/, '');
}

function verifyWebhookToken(provided, expected = process.env.CHATWOOT_WEBHOOK_SECRET) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isIncomingMessage(messageType) {
  return messageType === 'incoming' || messageType === 0;
}

function shouldHandleEvent(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.event !== 'message_created') return false;
  if (!isIncomingMessage(payload.message_type)) return false;
  if (payload.private) return false;
  if (payload.sender?.type === 'agent_bot') return false;
  if (typeof payload.content !== 'string' || !payload.content.trim()) return false;

  const status = payload.conversation?.status;
  if (status !== 'pending') return false;

  const accountId = Number(payload.account?.id);
  const conversationId = Number(payload.conversation?.id);
  if (!Number.isInteger(accountId) || accountId <= 0) return false;
  if (!Number.isInteger(conversationId) || conversationId <= 0) return false;

  return true;
}

function wantsHumanAgent(text) {
  if (typeof text !== 'string') return false;
  return HUMAN_HANDOFF_RE.test(text.trim());
}

function getHistory(conversationId) {
  const key = String(conversationId);
  const entry = historyStore.get(key);
  if (!entry) return [];
  if (Date.now() - entry.updatedAt > HISTORY_TTL_MS) {
    historyStore.delete(key);
    return [];
  }
  return entry.turns.slice(-MAX_HISTORY_TURNS);
}

function recordHistory(conversationId, userText, botText) {
  const key = String(conversationId);
  const prev = getHistory(conversationId);
  const next = [
    ...prev,
    { role: 'user', text: String(userText).slice(0, 600) },
    { role: 'bot', text: String(botText).slice(0, 600) },
  ].slice(-MAX_HISTORY_TURNS);

  // Evict oldest entry when cache reaches capacity.
  if (!historyStore.has(key) && historyStore.size >= MAX_CACHED_CONVOS) {
    const oldestKey = historyStore.keys().next().value;
    if (oldestKey !== undefined) historyStore.delete(oldestKey);
  }
  historyStore.set(key, { turns: next, updatedAt: Date.now() });
}

function formatItemLine(item) {
  const hasPortions = Array.isArray(item.portions) && item.portions.length > 0;
  const priceText = hasPortions
    ? `From ${fmtRs(Math.min(...item.portions.map((p) => Number(p.price) || 0)))}`
    : fmtRs(item.price);

  let kcalText = '';
  if (hasPortions) {
    const known = item.portions.filter((p) => p.calories != null);
    if (known.length) kcalText = ` · ${known.map((p) => `${p.label}: ${p.calories} kcal`).join(', ')}`;
  } else if (item.calories != null) {
    kcalText = ` · ${item.calories} kcal`;
  }

  return `- ${item.name} (${priceText}${kcalText})`;
}

function formatBotReply(result) {
  const parts = [String(result?.reply || '').trim()].filter(Boolean);

  if (Array.isArray(result?.items) && result.items.length > 0) {
    const lines = result.items.slice(0, 6).map(formatItemLine);
    parts.push(`Menu picks:\n${lines.join('\n')}`);
  }

  if (result?.order) {
    const o = result.order;
    const status = STATUS_LABEL[o.status] || o.status;
    const delivery =
      o.deliveryStatus && !['completed', 'cancelled'].includes(o.status)
        ? ` · ${DELIVERY_LABEL[o.deliveryStatus] || o.deliveryStatus}`
        : '';
    const trackUrl = `${getClientBaseUrl()}/track/${encodeURIComponent(o.reference)}`;
    parts.push(`Order ${o.reference}: ${status}${delivery} · ${fmtRs(o.total)}\nTrack: ${trackUrl}`);
  }

  if (result?.showCheckout) {
    parts.push(`Ready to order? Checkout here: ${getClientBaseUrl()}/checkout`);
  }

  return parts.join('\n\n') || "Sorry, I couldn't generate a reply right now. Please try again.";
}

async function chatwootRequest(path, body) {
  const token = process.env.CHATWOOT_BOT_TOKEN;
  if (!token) throw new Error('CHATWOOT_BOT_TOKEN is not configured');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHATWOOT_TIMEOUT_MS);
  try {
    const res = await fetch(`${getBaseUrl()}${path}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        api_access_token: token,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Chatwoot API ${path} HTTP ${res.status}: ${detail.slice(0, 200)}`);
    }
    return await res.json().catch(() => ({}));
  } finally {
    clearTimeout(timer);
  }
}

async function postMessage(accountId, conversationId, content) {
  return chatwootRequest(`/api/v1/accounts/${accountId}/conversations/${conversationId}/messages`, {
    content,
    message_type: 'outgoing',
    private: false,
  });
}

async function toggleConversationStatus(accountId, conversationId, status) {
  return chatwootRequest(`/api/v1/accounts/${accountId}/conversations/${conversationId}/toggle_status`, {
    status,
  });
}

async function handleWebhookEvent(payload) {
  if (!shouldHandleEvent(payload)) return { handled: false };

  const accountId = Number(payload.account.id);
  const conversationId = Number(payload.conversation.id);
  const message = payload.content.trim().slice(0, MAX_MESSAGE_LEN);

  if (wantsHumanAgent(message)) {
    const isRomanUrdu = ROMAN_URDU_HINT_RE.test(message);
    const handoffText = isRomanUrdu
      ? 'Bilkul! Main aap ki chat hamaray staff member ko transfer kar raha hoon. Woh jald aap se baat karenge.'
      : "Sure! I'm transferring you to a human team member now. Someone from our staff will be with you shortly.";
    await postMessage(accountId, conversationId, handoffText);
    await toggleConversationStatus(accountId, conversationId, 'open');
    historyStore.delete(String(conversationId));
    return { handled: true, handoff: true };
  }

  const history = getHistory(conversationId);
  const result = await chat({ message, history, cart: [] });
  const replyText = formatBotReply(result);

  await postMessage(accountId, conversationId, replyText);
  recordHistory(conversationId, message, result.reply || replyText);

  return { handled: true, handoff: false, mode: result.mode };
}

module.exports = {
  verifyWebhookToken,
  shouldHandleEvent,
  wantsHumanAgent,
  formatBotReply,
  handleWebhookEvent,
  _internal: { historyStore, getHistory, recordHistory },
};
