const crypto = require('crypto');

// Fire-and-forget, authenticated notification to an n8n webhook. No-op when N8N_WEBHOOK_URL is unset.
// Authentication: HMAC-SHA256 over `${timestamp}.${rawBody}` using N8N_WEBHOOK_SECRET (kept in env, never in code).
// The receiving n8n workflow recomputes the HMAC and rejects bad signatures and stale timestamps (replay protection).
// Failures never affect order processing and never log the URL, secret, signature or order contents.
const TIMEOUT_MS = 5000;
const EVENTS = new Set(['order.created']);
const MIN_SECRET_LENGTH = 32;

const sign = (secret, timestamp, rawBody) => crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');

function resolveConfig() {
  const url = process.env.N8N_WEBHOOK_URL;
  if (!url) return null;
  const secret = process.env.N8N_WEBHOOK_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    console.warn('n8n notify skipped: N8N_WEBHOOK_SECRET must be set (min 32 chars) when N8N_WEBHOOK_URL is configured');
    return null;
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    console.warn('n8n notify skipped: N8N_WEBHOOK_URL is not a valid URL');
    return null;
  }
  const isProd = process.env.NODE_ENV === 'production';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && !isProd)) {
    console.warn('n8n notify skipped: N8N_WEBHOOK_URL must use https in production');
    return null;
  }
  return { url: parsed.toString(), secret };
}

function buildRequest(order, event, secret, now = Date.now()) {
  const body = JSON.stringify({
    event,
    reference: String(order.reference),
    source: order.source,
    orderType: order.orderType,
    total: Number(order.total),
    // Only what a notification needs: no phone, address or payment details.
    customerName: order.customer && order.customer.name ? String(order.customer.name).slice(0, 100) : undefined,
    items: (order.items || []).slice(0, 100).map((i) => ({ name: String(i.name).slice(0, 200), quantity: Number(i.quantity) })),
    createdAt: order.createdAt,
  });
  const timestamp = String(Math.floor(now / 1000));
  return {
    body,
    headers: {
      'Content-Type': 'application/json',
      'X-Bazm-Event': event,
      'X-Bazm-Timestamp': timestamp,
      'X-Bazm-Signature': `sha256=${sign(secret, timestamp, body)}`,
    },
  };
}

function notifyOrder(order, event = 'order.created') {
  try {
    if (!EVENTS.has(event) || !order || !Array.isArray(order.items)) return;
    const cfg = resolveConfig();
    if (!cfg) return;
    const { body, headers } = buildRequest(order, event, cfg.secret);
    fetch(cfg.url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) })
      .then((res) => {
        if (!res.ok) console.warn(`n8n notify failed: HTTP ${res.status}`);
      })
      .catch((e) => console.warn(`n8n notify failed: ${e.name}`));
  } catch (e) {
    console.warn(`n8n notify error: ${e.name}`);
  }
}

module.exports = { notifyOrder, buildRequest, sign };
