// Fire-and-forget notification to an n8n webhook. No-op when N8N_WEBHOOK_URL is unset.
// Order data sent is limited to what a notification needs (no contact details beyond name).
function notifyOrder(order, event = 'order.created') {
  const url = process.env.N8N_WEBHOOK_URL;
  if (!url) return;
  const body = {
    event,
    reference: order.reference,
    source: order.source,
    orderType: order.orderType,
    total: order.total,
    customerName: order.customer && order.customer.name,
    items: order.items.map((i) => ({ name: i.name, quantity: i.quantity })),
    createdAt: order.createdAt,
  };
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) }).catch((e) =>
    console.warn('n8n notify failed:', e.message)
  );
}

module.exports = { notifyOrder };
