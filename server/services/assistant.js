// AI assistant (STUB provider).
// It answers ONLY from real database data via the fixed retrieval functions below.
// Intent detection is keyword-based; no LLM is called. To go live, replace `answer()`
// with an LLM call that selects one of these same tools (keep tools read-only).
// Consequential actions are returned as `proposedActions` and are never executed here.
const reports = require('./reports');

const rs = (n) => `Rs. ${Math.round(n)}`;
const fmtTag = (t) => String(t || '').replace(/_/g, ' ');

function rangeFor(q) {
  const now = new Date();
  if (/month/.test(q)) return { label: 'the last 30 days', range: reports.resolveRange() };
  if (/week/.test(q)) return { label: 'the last 7 days', range: reports.resolveRange(new Date(Date.now() - 6 * 86400000), now) };
  if (/yesterday/.test(q)) {
    const y = new Date(Date.now() - 86400000);
    return { label: 'yesterday', range: { from: reports.startOfDay(y), to: reports.endOfDay(y) } };
  }
  return { label: 'today', range: { from: reports.startOfDay(now), to: reports.endOfDay(now) } };
}

async function answer(question) {
  const q = String(question || '').toLowerCase();
  const { label, range } = rangeFor(q);

  if (/feedback|review|rating|complaint|complain|satisf|sentiment|customer.*say|quality|ambience|service/.test(q)) {
    const fb = await reports.feedbackSummary(range);
    if (!fb.count) {
      return {
        intent: 'feedback',
        text: `No dine-in customer feedback has been submitted for ${label}. Share the order QR code on bills or in Orders to start collecting reviews.`,
        data: fb,
        proposedActions: [],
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
      proposedActions: [],
    };
  }
  if (/low stock|running out|reorder|restock|inventory|stock/.test(q)) {
    const low = await reports.lowStock();
    if (!low.length) return { intent: 'low_stock', text: 'No ingredients are at or below their reorder threshold.', data: [], proposedActions: [] };
    return {
      intent: 'low_stock',
      text: `${low.length} ingredient(s) need reordering: ${low.map((i) => `${i.name} (${i.quantity} ${i.unit}, threshold ${i.reorderThreshold})`).join('; ')}.`,
      data: low,
      proposedActions: low.map((i) => ({ type: 'reorder', ingredient: i.name, requiresApproval: true, note: 'Proposal only. Nothing is ordered automatically.' })),
    };
  }
  if (/worst|weak|least|slow|unpopular/.test(q)) {
    const p = await reports.itemPerformance(range);
    return { intent: 'weak_items', text: `Weakest items for ${label}: ${p.weak.map((i) => `${i.name} (${i.quantity} sold)`).join(', ') || 'none'}.`, data: p.weak, proposedActions: [] };
  }
  if (/best|top|popular|selling|favou?rite/.test(q)) {
    const p = await reports.itemPerformance(range);
    return { intent: 'best_sellers', text: p.popular.length ? `Best sellers for ${label}: ${p.popular.map((i) => `${i.name} (${i.quantity} sold, ${rs(i.revenue)})`).join(', ')}.` : `No sales recorded for ${label}.`, data: p.popular, proposedActions: [] };
  }
  if (/source|channel|website|whatsapp|pos\b|dine|takeaway|compare/.test(q)) {
    const b = await reports.ordersBreakdown(range);
    const parts = Object.entries(b.bySource).map(([k, v]) => `${k}: ${v.count} orders, ${rs(v.revenue)}`);
    return { intent: 'order_sources', text: parts.length ? `Orders by source for ${label}: ${parts.join('; ')}.` : `No orders for ${label}.`, data: b.bySource, proposedActions: [] };
  }
  if (/sales|revenue|sold|earn|income|orders|how much|money/.test(q)) {
    const s = await reports.salesSummary(range);
    return { intent: 'sales', text: `Sales for ${label}: ${s.orders} orders, revenue ${rs(s.revenue)} (paid ${rs(s.paidRevenue)}), average order ${rs(s.averageOrder)}.`, data: { orders: s.orders, revenue: s.revenue, paidRevenue: s.paidRevenue, averageOrder: s.averageOrder }, proposedActions: [] };
  }
  return { intent: 'unknown', text: 'I can answer: sales/revenue (today, yesterday, this week, this month), best sellers, weakest items, order sources, low stock, and dine-in customer feedback/complaints.', data: null, proposedActions: [] };
}

module.exports = { answer };
