const Order = require('../models/Order');
const MenuItem = require('../models/MenuItem');
const Ingredient = require('../models/Ingredient');
const Feedback = require('../models/Feedback');

const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const endOfDay = (d) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };

// Resolve ?from=&to= (YYYY-MM-DD). Default: last 30 days.
function resolveRange(from, to) {
  const t = to ? new Date(to) : new Date();
  const f = from ? new Date(from) : new Date(Date.now() - 29 * 86400000);
  if (isNaN(f) || isNaN(t)) throw Object.assign(new Error('Invalid date range'), { status: 400 });
  return { from: startOfDay(f), to: endOfDay(t) };
}

const active = (range) => ({ createdAt: { $gte: range.from, $lte: range.to }, status: { $ne: 'cancelled' } });

async function salesSummary(range) {
  const [t] = await Order.aggregate([
    { $match: active(range) },
    { $group: { _id: null, orders: { $sum: 1 }, revenue: { $sum: '$total' }, paidRevenue: { $sum: { $cond: [{ $eq: ['$payment.status', 'paid'] }, '$total', 0] } } } },
  ]);
  const byDay = await Order.aggregate([
    { $match: active(range) },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, orders: { $sum: 1 }, revenue: { $sum: '$total' } } },
    { $sort: { _id: 1 } },
  ]);
  const orders = t?.orders || 0;
  const revenue = t?.revenue || 0;
  return { from: range.from, to: range.to, orders, revenue, paidRevenue: t?.paidRevenue || 0, averageOrder: orders ? Math.round(revenue / orders) : 0, byDay: byDay.map((d) => ({ date: d._id, orders: d.orders, revenue: d.revenue })) };
}

async function ordersBreakdown(range) {
  const group = async (field, match = { createdAt: { $gte: range.from, $lte: range.to } }) =>
    Object.fromEntries((await Order.aggregate([{ $match: match }, { $group: { _id: `$${field}`, count: { $sum: 1 }, revenue: { $sum: '$total' } } }])).map((x) => [x._id, { count: x.count, revenue: x.revenue }]));
  return { from: range.from, to: range.to, byStatus: await group('status'), bySource: await group('source', active(range)), byType: await group('orderType', active(range)) };
}

async function itemPerformance(range, limit = 5) {
  const sold = await Order.aggregate([
    { $match: active(range) },
    { $unwind: '$items' },
    { $group: { _id: '$items.name', quantity: { $sum: '$items.quantity' }, revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } } } },
  ]);
  const soldMap = Object.fromEntries(sold.map((s) => [s._id, s]));
  const all = (await MenuItem.find().select('name')).map((m) => ({ name: m.name, quantity: soldMap[m.name]?.quantity || 0, revenue: soldMap[m.name]?.revenue || 0 }));
  const sorted = [...all].sort((a, b) => b.quantity - a.quantity);
  return { from: range.from, to: range.to, popular: sorted.filter((i) => i.quantity > 0).slice(0, limit), weak: [...sorted].reverse().slice(0, limit) };
}

async function lowStock() {
  const all = await Ingredient.find().sort('name');
  return all.filter((i) => i.lowStock).map((i) => ({ _id: i._id, name: i.name, quantity: i.quantity, unit: i.unit, reorderThreshold: i.reorderThreshold }));
}

const round1 = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10) / 10 : null);

async function feedbackSummary(range) {
  const match = { createdAt: { $gte: range.from, $lte: range.to } };

  const [agg] = await Feedback.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        avgOverall: { $avg: '$overallRating' },
        avgFood: { $avg: '$ratings.food' },
        avgService: { $avg: '$ratings.service' },
        avgAmbience: { $avg: '$ratings.ambience' },
        lowCount: { $sum: { $cond: [{ $lte: ['$overallRating', 3] }, 1, 0] } },
      },
    },
  ]);

  const distRaw = await Feedback.aggregate([
    { $match: match },
    { $group: { _id: '$overallRating', count: { $sum: 1 } } },
  ]);
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const d of distRaw) {
    if (distribution[d._id] !== undefined) distribution[d._id] = d.count;
  }

  const tagCounts = await Feedback.aggregate([
    { $match: match },
    { $unwind: '$tags' },
    { $group: { _id: '$tags', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]);
  const posSet = new Set(Feedback.POSITIVE_TAGS);
  const negSet = new Set(Feedback.NEGATIVE_TAGS);
  const topPositiveTags = tagCounts.filter((t) => posSet.has(t._id)).slice(0, 5).map((t) => ({ tag: t._id, count: t.count }));
  const topNegativeTags = tagCounts.filter((t) => negSet.has(t._id)).slice(0, 5).map((t) => ({ tag: t._id, count: t.count }));

  const dishRaw = await Feedback.aggregate([
    { $match: match },
    { $unwind: '$itemRatings' },
    {
      $group: {
        _id: '$itemRatings.name',
        up: { $sum: { $cond: [{ $eq: ['$itemRatings.sentiment', 'up'] }, 1, 0] } },
        down: { $sum: { $cond: [{ $eq: ['$itemRatings.sentiment', 'down'] }, 1, 0] } },
      },
    },
  ]);
  const dishes = dishRaw.map((d) => {
    const total = d.up + d.down;
    return { name: d._id, up: d.up, down: d.down, total, approvalRate: total ? Math.round((d.up / total) * 100) : 0 };
  });
  const topDishes = [...dishes].filter((d) => d.up > 0).sort((a, b) => b.approvalRate - a.approvalRate || b.up - a.up).slice(0, 5);
  const flaggedDishes = [...dishes].filter((d) => d.down > 0).sort((a, b) => b.down - a.down || a.approvalRate - b.approvalRate).slice(0, 5);

  const recentLow = await Feedback.find({ ...match, overallRating: { $lte: 3 }, comment: { $exists: true, $ne: '' } })
    .select('orderReference tableNumber overallRating tags comment createdAt')
    .sort('-createdAt')
    .limit(5)
    .lean();

  return {
    from: range.from,
    to: range.to,
    count: agg?.count || 0,
    lowCount: agg?.lowCount || 0,
    averageOverall: round1(agg?.avgOverall),
    averageFood: round1(agg?.avgFood),
    averageService: round1(agg?.avgService),
    averageAmbience: round1(agg?.avgAmbience),
    distribution,
    topPositiveTags,
    topNegativeTags,
    topDishes,
    flaggedDishes,
    recentLowComments: recentLow,
  };
}

module.exports = { resolveRange, startOfDay, endOfDay, salesSummary, ordersBreakdown, itemPerformance, lowStock, feedbackSummary };
