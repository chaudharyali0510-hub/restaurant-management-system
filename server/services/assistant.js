// Admin-only AI Business Advisor powered by Gemini (with rule-based fallback).
//
// Grounding & safety model:
//  - Only sees pre-aggregated, read-only business metrics computed by `reports.js`.
//  - Never runs arbitrary DB queries or sees auth secrets / raw customer PII.
//  - Never mutates the database directly; returns structured `proposedActions` that
//    are validated against real DB records and require explicit Admin approval (with Undo).
const reports = require('./reports');
const Settings = require('../models/Settings');
const { hasAnyLlmKey, hasFallbackKey, callFallbackProviders } = require('./llmFallback');

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const API_REVISION = '2026-05-20';
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash'];

const SNAPSHOT_TTL_MS = 30 * 1000;
const BRIEFING_TTL_MS = 20 * 60 * 1000;

const snapshotCache = new Map();
let briefingCache = null;

const rs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-PK')}`;
const fmtTag = (t) => String(t || '').replace(/_/g, ' ');

function invalidateCache() {
  snapshotCache.clear();
  briefingCache = null;
}

function timeframeToRange(timeframe = '7d') {
  const now = new Date();
  if (timeframe === 'today') {
    return { key: 'today', label: 'today', range: { from: reports.startOfDay(now), to: reports.endOfDay(now) } };
  }
  if (timeframe === '30d') {
    return { key: '30d', label: 'the last 30 days', range: reports.resolveRange() };
  }
  return {
    key: '7d',
    label: 'the last 7 days',
    range: reports.resolveRange(new Date(Date.now() - 6 * 86400000), now),
  };
}

function rangeForQuestion(q) {
  const now = new Date();
  if (/month|30\s*day/.test(q)) return { label: 'the last 30 days', range: reports.resolveRange() };
  if (/week|7\s*day/.test(q)) return { label: 'the last 7 days', range: reports.resolveRange(new Date(Date.now() - 6 * 86400000), now) };
  if (/yesterday/.test(q)) {
    const y = new Date(Date.now() - 86400000);
    return { label: 'yesterday', range: { from: reports.startOfDay(y), to: reports.endOfDay(y) } };
  }
  return { label: 'today', range: { from: reports.startOfDay(now), to: reports.endOfDay(now) } };
}

async function getCachedSnapshot(timeframe = '7d', force = false) {
  const tf = timeframeToRange(timeframe);
  const hit = snapshotCache.get(tf.key);
  if (!force && hit && Date.now() - hit.at < SNAPSHOT_TTL_MS) {
    return { ...tf, snapshot: hit.snapshot };
  }
  const snapshot = await reports.businessSnapshot(tf.range);
  snapshotCache.set(tf.key, { at: Date.now(), snapshot });
  return { ...tf, snapshot };
}

// ---------------------------------------------------------------------------------------------
// Gemini Interactions API helper (matches server/services/chatbot.js)
// ---------------------------------------------------------------------------------------------

const ADVISOR_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    highlights: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          value: { type: 'string' },
          tone: { type: 'string', enum: ['good', 'warn', 'bad', 'neutral'] },
        },
        required: ['label', 'value', 'tone'],
      },
    },
    proposedActions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['toggle_menu_availability', 'update_menu_price', 'update_reorder_threshold', 'restock_ingredient', 'navigate'],
          },
          label: { type: 'string' },
          reason: { type: 'string' },
          targetName: { type: 'string' },
          payload: { type: 'object' },
        },
        required: ['type', 'label', 'reason'],
      },
    },
    followUps: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['reply', 'highlights', 'proposedActions', 'followUps'],
};

function systemInstruction(restaurantName) {
  return [
    `You are the AI Business Advisor for "${restaurantName}", a restaurant in Pakistan (currency: PKR / Rs.).`,
    'You speak directly to the restaurant Admin (owner). Be concise, practical, data-driven, and strategic.',
    'STRICT GROUNDING RULES:',
    '- Use ONLY the numbers, dish names, ingredient names, and metrics present in the DATA JSON provided.',
    '- NEVER invent figures, costs, or dish names. If ingredient costs are not set (costedCount = 0 or marginPercent = null), say so clearly and suggest adding optional costPerUnit in Inventory.',
    '- Format currency as "Rs. 1,250". Keep replies crisp (3-6 sentences or short bullet points).',
    '- Return 2-4 `highlights` (short KPI callouts with tone: good/warn/bad/neutral).',
    '- Return 0-3 `proposedActions` ONLY when concretely helpful. Allowed types:',
    '  1. "toggle_menu_availability": targetName = exact MenuItem name from catalog.menuItems, payload = { "isAvailable": true|false }',
    '  2. "update_menu_price": targetName = exact MenuItem name, payload = { "price": <integer PKR> }',
    '  3. "update_reorder_threshold": targetName = exact Ingredient name from catalog.ingredients, payload = { "reorderThreshold": <number> }',
    '  4. "restock_ingredient": targetName = exact Ingredient name, payload = { "addQuantity": <positive number> }',
    '  5. "navigate": targetName = tab name ("Inventory"|"Menu"|"Feedback"|"Orders"|"Reports"|"Staff"|"Tables"|"Riders"|"Settings"), payload = { "tab": "<tab name>" }',
    '- Every action is a PROPOSAL requiring human approval; never claim you already changed the database.',
    '- Return 2-3 short `followUps` the admin might want to ask next.',
  ].join('\n');
}

function extractText(payload) {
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

async function requestGeminiModel(model, { prompt, restaurantName }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(process.env.GEMINI_TIMEOUT_MS) || 20000);
  try {
    const res = await fetch(GEMINI_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY,
        'Api-Revision': API_REVISION,
      },
      body: JSON.stringify({
        model,
        store: false,
        system_instruction: systemInstruction(restaurantName),
        input: prompt,
        response_format: { type: 'text', mime_type: 'application/json', schema: ADVISOR_SCHEMA },
        generation_config: {
          ...(!/lite/i.test(model) && { thinking_level: 'low' }),
          max_output_tokens: 1400,
        },
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(`Gemini (${model}) HTTP ${res.status}: ${payload?.error?.message || 'request failed'}`);
      err.status = res.status;
      throw err;
    }
    const text = extractText(payload).trim();
    const parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    if (typeof parsed?.reply !== 'string' || !parsed.reply.trim()) {
      throw new Error(`Gemini (${model}) returned an empty reply`);
    }
    return { parsed, model };
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini({ prompt, restaurantName }) {
  const primary = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const models = [primary, ...FALLBACK_MODELS.filter((m) => m !== primary)];
  let lastErr;
  for (const model of models) {
    try {
      return await requestGeminiModel(model, { prompt, restaurantName });
    } catch (err) {
      lastErr = err;
      const transient = err.name === 'AbortError' || [429, 500, 502, 503, 504].includes(err.status);
      if (!transient) throw err;
    }
  }
  throw lastErr;
}

// ---------------------------------------------------------------------------------------------
// Rule-based fallback (used when GEMINI_API_KEY is unset or Gemini fails)
// ---------------------------------------------------------------------------------------------

async function fallbackAnswer(question) {
  const q = String(question || '').toLowerCase();
  const { label, range } = rangeForQuestion(q);

  if (/feedback|review|rating|complaint|complain|satisf|sentiment|customer.*say|quality|ambience|service/.test(q)) {
    const fb = await reports.feedbackSummary(range);
    if (!fb.count) {
      return {
        intent: 'feedback',
        text: `No dine-in customer feedback has been submitted for ${label}. Share the order QR code on bills or in Orders to start collecting reviews.`,
        data: fb,
        highlights: [{ label: 'Reviews', value: '0', tone: 'neutral' }],
        proposedActions: [{ type: 'navigate', label: 'Open Feedback Tab', reason: 'Inspect customer reviews', targetName: 'Feedback', payload: { tab: 'Feedback' } }],
        followUps: ['What are today sales?', 'Which ingredients are low stock?'],
      };
    }
    const subParts = [
      fb.averageFood !== null ? `Food ${fb.averageFood}/5` : null,
      fb.averageService !== null ? `Service ${fb.averageService}/5` : null,
      fb.averageAmbience !== null ? `Ambience ${fb.averageAmbience}/5` : null,
    ].filter(Boolean);
    const parts = [
      `Dine-in feedback for ${label}: ${fb.count} review(s), average ${fb.averageOverall}/5${subParts.length ? ` (${subParts.join(', ')})` : ''}.`,
    ];
    if (fb.topPositiveTags.length) {
      parts.push(`Top praise: ${fb.topPositiveTags.slice(0, 3).map((t) => `${fmtTag(t.tag)} (${t.count})`).join(', ')}.`);
    }
    if (fb.topNegativeTags.length) {
      parts.push(`Top complaints: ${fb.topNegativeTags.slice(0, 3).map((t) => `${fmtTag(t.tag)} (${t.count})`).join(', ')}.`);
    }
    if (fb.flaggedDishes.length) {
      parts.push(`Dishes receiving negative votes: ${fb.flaggedDishes.slice(0, 3).map((d) => `${d.name} (${d.down} down / ${d.total})`).join(', ')}.`);
    }
    return {
      intent: 'feedback',
      text: parts.join(' '),
      data: fb,
      highlights: [
        { label: 'Avg Rating', value: `${fb.averageOverall}/5`, tone: fb.averageOverall >= 4 ? 'good' : 'warn' },
        { label: 'Reviews', value: String(fb.count), tone: 'neutral' },
      ],
      proposedActions: [{ type: 'navigate', label: 'Review Feedback', reason: 'Check customer comments', targetName: 'Feedback', payload: { tab: 'Feedback' } }],
      followUps: ['Show best selling items this week', 'Which items are weakest this month?'],
    };
  }

  if (/low stock|running out|reorder|restock|inventory|stock|expir/.test(q)) {
    const low = await reports.lowStock();
    if (!low.length) {
      return {
        intent: 'low_stock',
        text: 'No ingredients are at or below their reorder threshold.',
        data: [],
        highlights: [{ label: 'Low Stock', value: '0 items', tone: 'good' }],
        proposedActions: [],
        followUps: ['What are today sales?', 'Show dish margins'],
      };
    }
    return {
      intent: 'low_stock',
      text: `${low.length} ingredient(s) need reordering: ${low.map((i) => `${i.name} (${i.quantity} ${i.unit}, threshold ${i.reorderThreshold})`).join('; ')}.`,
      data: low,
      highlights: [{ label: 'Low Stock Items', value: String(low.length), tone: 'warn' }],
      proposedActions: low.slice(0, 3).map((i) => ({
        type: 'restock_ingredient',
        ingredient: i.name,
        targetName: i.name,
        label: `Restock "${i.name}" (+${Math.max(5, Math.ceil((i.reorderThreshold || 5) * 2))} ${i.unit})`,
        reason: `Currently at ${i.quantity} ${i.unit} (threshold ${i.reorderThreshold})`,
        payload: { addQuantity: Math.max(5, Math.ceil((i.reorderThreshold || 5) * 2)) },
        requiresApproval: true,
        note: 'Proposal only. Nothing is ordered automatically.',
      })),
      followUps: ['Which dishes are blocked by stock?', 'What are today sales?'],
    };
  }

  if (/margin|cost|profit/.test(q)) {
    const margins = await reports.menuMargins(range);
    const costed = margins.filter((m) => m.marginPercent !== null).sort((a, b) => a.marginPercent - b.marginPercent);
    if (!costed.length) {
      return {
        intent: 'margins',
        text: 'No dishes have ingredient costs set yet. Add optional Cost / unit (Rs.) to ingredients in Inventory to unlock live dish cost and gross margin analysis.',
        data: [],
        highlights: [{ label: 'Costed Dishes', value: `0 / ${margins.length}`, tone: 'neutral' }],
        proposedActions: [{ type: 'navigate', label: 'Add Ingredient Costs', reason: 'Set optional costPerUnit in Inventory', targetName: 'Inventory', payload: { tab: 'Inventory' } }],
        followUps: ['Show best selling items this week', 'Which ingredients are low stock?'],
      };
    }
    const lowest = costed.slice(0, 3);
    const highest = [...costed].reverse().slice(0, 3);
    return {
      intent: 'margins',
      text: `Margin analysis (${costed.length}/${margins.length} dishes costed): lowest margins — ${lowest.map((m) => `${m.name} (${m.marginPercent}%, cost ${rs(m.estimatedCost)} vs ${rs(m.basePrice)})`).join(', ')}; highest margins — ${highest.map((m) => `${m.name} (${m.marginPercent}%)`).join(', ')}.`,
      data: costed,
      highlights: [
        { label: 'Costed Dishes', value: `${costed.length}/${margins.length}`, tone: 'neutral' },
        { label: 'Lowest Margin', value: `${lowest[0].name} (${lowest[0].marginPercent}%)`, tone: lowest[0].marginPercent < 40 ? 'warn' : 'good' },
      ],
      proposedActions: [],
      followUps: ['Which items are weakest this month?', 'What are today sales?'],
    };
  }

  if (/worst|weak|least|slow|unpopular/.test(q)) {
    const p = await reports.itemPerformance(range);
    return {
      intent: 'weak_items',
      text: `Weakest items for ${label}: ${p.weak.map((i) => `${i.name} (${i.quantity} sold)`).join(', ') || 'none'}.`,
      data: p.weak,
      highlights: [{ label: 'Slowest Dish', value: p.weak[0]?.name || 'None', tone: 'warn' }],
      proposedActions: [],
      followUps: ['Show best selling items this week', 'Show dish margins'],
    };
  }

  if (/best|top|popular|selling|favou?rite/.test(q)) {
    const p = await reports.itemPerformance(range);
    return {
      intent: 'best_sellers',
      text: p.popular.length ? `Best sellers for ${label}: ${p.popular.map((i) => `${i.name} (${i.quantity} sold, ${rs(i.revenue)})`).join(', ')}.` : `No sales recorded for ${label}.`,
      data: p.popular,
      highlights: p.popular[0] ? [{ label: 'Top Seller', value: `${p.popular[0].name} (${p.popular[0].quantity})`, tone: 'good' }] : [],
      proposedActions: [],
      followUps: ['Which items are weakest this month?', 'Compare order sources this week'],
    };
  }

  if (/source|channel|website|whatsapp|pos\b|dine|takeaway|compare/.test(q)) {
    const b = await reports.ordersBreakdown(range);
    const parts = Object.entries(b.bySource).map(([k, v]) => `${k}: ${v.count} orders, ${rs(v.revenue)}`);
    return {
      intent: 'order_sources',
      text: parts.length ? `Orders by source for ${label}: ${parts.join('; ')}.` : `No orders for ${label}.`,
      data: b.bySource,
      highlights: Object.entries(b.bySource).slice(0, 3).map(([k, v]) => ({ label: k.toUpperCase(), value: `${v.count} (${rs(v.revenue)})`, tone: 'neutral' })),
      proposedActions: [],
      followUps: ['What are today sales?', 'Show best selling items this week'],
    };
  }

  if (/sales|revenue|sold|earn|income|orders|how much|money/.test(q)) {
    const s = await reports.salesSummary(range);
    return {
      intent: 'sales',
      text: `Sales for ${label}: ${s.orders} orders, revenue ${rs(s.revenue)} (paid ${rs(s.paidRevenue)}), average order ${rs(s.averageOrder)}.`,
      data: { orders: s.orders, revenue: s.revenue, paidRevenue: s.paidRevenue, averageOrder: s.averageOrder },
      highlights: [
        { label: 'Revenue', value: rs(s.revenue), tone: 'good' },
        { label: 'Orders', value: String(s.orders), tone: 'neutral' },
        { label: 'Avg Order', value: rs(s.averageOrder), tone: 'neutral' },
      ],
      proposedActions: [],
      followUps: ['Show best selling items this week', 'Compare order sources this week'],
    };
  }

  return {
    intent: 'unknown',
    text: 'I can advise on sales & trends, dish profit margins, best/weakest sellers, order channels, low/expiring stock, and dine-in customer feedback.',
    data: null,
    highlights: [],
    proposedActions: [],
    followUps: ['What are today sales?', 'Which ingredients are low stock?', 'Show dish margins'],
  };
}

// ---------------------------------------------------------------------------------------------
// Public Advisor API
// ---------------------------------------------------------------------------------------------

async function callAdvisorLlm({ prompt, restaurantName }) {
  let geminiErr;
  if (process.env.GEMINI_API_KEY) {
    try {
      const { parsed, model } = await callGemini({ prompt, restaurantName });
      return { parsed, model, provider: `Gemini (${model})` };
    } catch (err) {
      geminiErr = err;
      console.warn('[advisor] Gemini failed:', err.message);
    }
  }
  if (hasFallbackKey()) {
    const fb = await callFallbackProviders({
      system: systemInstruction(restaurantName),
      prompt,
      schema: ADVISOR_SCHEMA,
      maxTokens: 1400,
    });
    console.info(`[advisor] Answered using fallback provider: ${fb.provider}`);
    return fb;
  }
  throw geminiErr || new Error('No LLM API keys configured');
}

async function askAdvisor({ question, history = [], timeframe = '7d' }) {
  const cleanQ = String(question || '').trim();
  if (!hasAnyLlmKey()) {
    const fb = await fallbackAnswer(cleanQ);
    return {
      stub: true,
      mode: 'fallback',
      model: 'rule-based',
      provider: 'rule-based fallback (no AI API keys configured)',
      ...fb,
      reply: fb.text,
    };
  }

  try {
    const [{ snapshot, label }, settings] = await Promise.all([
      getCachedSnapshot(timeframe),
      Settings.get(),
    ]);
    const convo = (Array.isArray(history) ? history : [])
      .slice(-6)
      .filter((h) => h && typeof h.text === 'string' && h.text.trim())
      .map((h) => `${h.role === 'user' ? 'Admin' : 'Advisor'}: ${h.text.slice(0, 500)}`)
      .join('\n');

    const prompt = [
      `ACTIVE TIMEFRAME: ${label} (${snapshot.range.from} to ${snapshot.range.to})`,
      `DATA (JSON, authoritative live restaurant records):\n${JSON.stringify(snapshot)}`,
      convo ? `CONVERSATION SO FAR:\n${convo}` : 'CONVERSATION SO FAR: (new chat)',
      `ADMIN QUESTION:\n${cleanQ}`,
    ].join('\n\n');

    const { parsed, model, provider } = await callAdvisorLlm({
      prompt,
      restaurantName: settings?.name || 'Bazm Restaurant',
    });

    return {
      stub: false,
      mode: 'ai',
      model,
      provider,
      intent: 'ai_advisor',
      text: parsed.reply,
      reply: parsed.reply,
      data: null,
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights.slice(0, 4) : [],
      proposedActions: Array.isArray(parsed.proposedActions) ? parsed.proposedActions.slice(0, 4) : [],
      followUps: Array.isArray(parsed.followUps) ? parsed.followUps.slice(0, 3) : [],
    };
  } catch (err) {
    console.warn('[advisor] All AI providers failed, falling back to rule-based:', err.message);
    const fb = await fallbackAnswer(cleanQ);
    return {
      stub: true,
      mode: 'fallback',
      model: 'rule-based',
      provider: 'rule-based fallback (AI providers unavailable)',
      ...fb,
      reply: fb.text,
    };
  }
}

function buildRuleBasedBriefing(todaySnap, snapshot) {
  const lowCount = snapshot.inventory.lowStock.length + snapshot.inventory.outOfStock.length;
  const expCount = snapshot.inventory.expired.length + snapshot.inventory.expiringSoon.length;
  const summary = [
    `Today: ${todaySnap.snapshot.sales.orders} order(s), ${rs(todaySnap.snapshot.sales.revenue)} revenue.`,
    `Last 7 days: ${snapshot.sales.orders} order(s), ${rs(snapshot.sales.revenue)} (${snapshot.sales.revenueChangePct >= 0 ? '+' : ''}${snapshot.sales.revenueChangePct}% vs prior week).`,
    lowCount ? `${lowCount} ingredient(s) are low or out of stock.` : 'Inventory stock levels look healthy.',
    expCount ? `${expCount} ingredient(s) are expired or expiring within 7 days.` : null,
  ]
    .filter(Boolean)
    .join(' ');

  const proposedActions = [];
  for (const ing of [...snapshot.inventory.outOfStock, ...snapshot.inventory.lowStock].slice(0, 2)) {
    proposedActions.push({
      type: 'restock_ingredient',
      targetName: ing.name,
      label: `Restock "${ing.name}" (+${Math.max(5, Math.ceil((ing.reorderThreshold || 5) * 2))} ${ing.unit})`,
      reason: `Stock is ${ing.quantity} ${ing.unit} (threshold ${ing.reorderThreshold})`,
      payload: { addQuantity: Math.max(5, Math.ceil((ing.reorderThreshold || 5) * 2)) },
    });
  }

  return {
    mode: 'fallback',
    model: 'rule-based',
    provider: 'rule-based briefing',
    generatedAt: new Date().toISOString(),
    reply: summary,
    highlights: [
      { label: "Today's Revenue", value: rs(todaySnap.snapshot.sales.revenue), tone: 'good' },
      {
        label: '7-Day Trend',
        value: `${snapshot.sales.revenueChangePct >= 0 ? '+' : ''}${snapshot.sales.revenueChangePct}%`,
        tone: snapshot.sales.revenueChangePct >= 0 ? 'good' : 'warn',
      },
      { label: 'Stock Alerts', value: String(lowCount + expCount), tone: lowCount + expCount > 0 ? 'warn' : 'good' },
      {
        label: 'Feedback (7d)',
        value: snapshot.feedback.averageOverall ? `${snapshot.feedback.averageOverall}/5` : 'No reviews',
        tone: !snapshot.feedback.averageOverall ? 'neutral' : snapshot.feedback.averageOverall >= 4 ? 'good' : 'warn',
      },
    ],
    proposedActions,
    followUps: ['Which dishes have the best and worst margins?', 'What are our peak hours this week?', 'Any customer complaints to fix?'],
  };
}

async function generateBriefing({ force = false } = {}) {
  if (!force && briefingCache && Date.now() - briefingCache.at < BRIEFING_TTL_MS) {
    return { ...briefingCache.value, cached: true };
  }

  const [{ snapshot }, todaySnap, settings] = await Promise.all([
    getCachedSnapshot('7d', force),
    getCachedSnapshot('today', force),
    Settings.get(),
  ]);

  const combined = {
    todaySales: todaySnap.snapshot.sales,
    last7Days: snapshot,
  };

  if (!hasAnyLlmKey()) {
    const value = buildRuleBasedBriefing(todaySnap, snapshot);
    briefingCache = { at: Date.now(), value };
    return { ...value, cached: false };
  }

  try {
    const prompt = [
      'Generate a crisp Daily Executive Briefing for the restaurant Admin.',
      'Cover: (1) Today & 7-day revenue trend, (2) Urgent stock/expiry/dish alerts, (3) Top 1-2 concrete recommendations.',
      `DATA (JSON, authoritative live restaurant records):\n${JSON.stringify(combined)}`,
    ].join('\n\n');

    const { parsed, model, provider } = await callAdvisorLlm({
      prompt,
      restaurantName: settings?.name || 'Bazm Restaurant',
    });

    const value = {
      mode: 'ai',
      model,
      provider,
      generatedAt: new Date().toISOString(),
      reply: parsed.reply,
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights.slice(0, 4) : [],
      proposedActions: Array.isArray(parsed.proposedActions) ? parsed.proposedActions.slice(0, 3) : [],
      followUps: Array.isArray(parsed.followUps) ? parsed.followUps.slice(0, 3) : [],
    };
    briefingCache = { at: Date.now(), value };
    return { ...value, cached: false };
  } catch (err) {
    console.warn('[advisor] Briefing AI failed, using rule-based fallback:', err.message);
    const value = buildRuleBasedBriefing(todaySnap, snapshot);
    briefingCache = { at: Date.now(), value };
    return { ...value, cached: false };
  }
}

module.exports = { answer: fallbackAnswer, askAdvisor, generateBriefing, invalidateCache };
