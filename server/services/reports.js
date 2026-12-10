const Order = require('../models/Order');
const MenuItem = require('../models/MenuItem');
const Ingredient = require('../models/Ingredient');
const Feedback = require('../models/Feedback');
const Table = require('../models/Table');
const User = require('../models/User');
const StaffRequest = require('../models/StaffRequest');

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

async function menuMargins(range) {
  const sold = await Order.aggregate([
    { $match: active(range) },
    { $unwind: '$items' },
    {
      $group: {
        _id: '$items.name',
        quantity: { $sum: '$items.quantity' },
        revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } },
      },
    },
  ]);
  const soldMap = Object.fromEntries(sold.map((s) => [s._id, s]));

  const items = await MenuItem.find()
    .populate('category', 'name')
    .populate('ingredients.ingredient', 'name unit quantity costPerUnit expiryDate')
    .sort('name')
    .lean();

  const now = new Date();
  return items.map((m) => {
    const recipe = m.ingredients || [];
    let totalCost = 0;
    let costedCount = 0;
    let blockedByStock = false;
    for (const r of recipe) {
      const ing = r.ingredient;
      if (!ing) {
        blockedByStock = true;
        continue;
      }
      if (ing.quantity <= 0 || ing.quantity < r.quantity || (ing.expiryDate && new Date(ing.expiryDate) < now)) {
        blockedByStock = true;
      }
      if (typeof ing.costPerUnit === 'number' && Number.isFinite(ing.costPerUnit) && ing.costPerUnit >= 0) {
        totalCost += ing.costPerUnit * (r.quantity || 0);
        costedCount += 1;
      }
    }
    const costCoverage =
      recipe.length === 0 || costedCount === 0
        ? 'none'
        : costedCount === recipe.length
          ? 'full'
          : 'partial';
    const estimatedCost = costCoverage === 'none' ? null : Math.round(totalCost * 100) / 100;
    const basePrice = m.portions && m.portions.length > 0 ? Math.min(...m.portions.map((p) => p.price)) : m.price;
    const grossProfit = estimatedCost !== null ? Math.round((basePrice - estimatedCost) * 100) / 100 : null;
    const marginPercent =
      estimatedCost !== null && basePrice > 0 ? Math.round(((basePrice - estimatedCost) / basePrice) * 100) : null;
    const stats = soldMap[m.name] || { quantity: 0, revenue: 0 };
    return {
      id: String(m._id),
      name: m.name,
      category: m.category?.name || 'Other',
      price: m.price,
      basePrice,
      isAvailable: m.isAvailable !== false,
      blockedByStock,
      quantitySold: stats.quantity,
      revenue: stats.revenue,
      estimatedCost,
      grossProfit,
      marginPercent,
      costCoverage,
    };
  });
}

async function businessSnapshot(range) {
  const spanMs = Math.max(86400000, range.to.getTime() - range.from.getTime() + 1);
  const prevRange = {
    from: new Date(range.from.getTime() - spanMs),
    to: new Date(range.from.getTime() - 1),
  };

  const [sales, prevSales, breakdown, perf, margins, feedback, ingredients, tables, riders, pendingStaff, peakRaw] =
    await Promise.all([
      salesSummary(range),
      salesSummary(prevRange),
      ordersBreakdown(range),
      itemPerformance(range, 8),
      menuMargins(range),
      feedbackSummary(range),
      Ingredient.find().sort('name'),
      Table.find().select('status').lean(),
      User.find({ role: 'rider', isActive: { $ne: false } }).select('name isAvailable').lean(),
      StaffRequest.countDocuments({ status: 'pending' }),
      Order.aggregate([
        { $match: active(range) },
        {
          $group: {
            _id: { $hour: '$createdAt' },
            orders: { $sum: 1 },
            revenue: { $sum: '$total' },
          },
        },
        { $sort: { orders: -1, revenue: -1 } },
        { $limit: 5 },
      ]),
    ]);

  const pct = (curr, prev) => {
    if (!prev) return curr > 0 ? 100 : 0;
    return Math.round(((curr - prev) / prev) * 100);
  };

  const cancelledCount = breakdown.byStatus?.cancelled?.count || 0;
  const totalWithCancelled = sales.orders + cancelledCount;
  const cancellationRatePct = totalWithCancelled ? Math.round((cancelledCount / totalWithCancelled) * 100) : 0;

  const now = new Date();
  const soonCutoff = new Date(now.getTime() + 7 * 86400000);
  const ingSummary = ingredients.map((i) => {
    const exp = i.expiryDate ? new Date(i.expiryDate) : null;
    const expiringSoon = Boolean(exp && exp >= now && exp <= soonCutoff);
    return {
      id: String(i._id),
      name: i.name,
      unit: i.unit,
      quantity: i.quantity,
      reorderThreshold: i.reorderThreshold,
      costPerUnit: i.costPerUnit ?? null,
      status: i.status,
      isExpired: i.isExpired,
      outOfStock: i.outOfStock,
      lowStock: i.lowStock,
      expiringSoon,
      expiryDate: exp ? exp.toISOString().slice(0, 10) : null,
    };
  });

  const activeOrderStatuses = ['pending', 'confirmed', 'preparing', 'ready'];
  const liveOrders = await Order.aggregate([
    { $match: { status: { $in: activeOrderStatuses } } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);

  return {
    range: { from: range.from.toISOString().slice(0, 10), to: range.to.toISOString().slice(0, 10) },
    sales: {
      orders: sales.orders,
      revenue: sales.revenue,
      paidRevenue: sales.paidRevenue,
      unpaidRevenue: Math.max(0, sales.revenue - sales.paidRevenue),
      averageOrder: sales.averageOrder,
      cancelledOrders: cancelledCount,
      cancellationRatePct,
      prevOrders: prevSales.orders,
      prevRevenue: prevSales.revenue,
      ordersChangePct: pct(sales.orders, prevSales.orders),
      revenueChangePct: pct(sales.revenue, prevSales.revenue),
      byDay: sales.byDay.slice(-14),
    },
    peakHoursUtc: peakRaw.map((p) => ({ hour: p._id, orders: p.orders, revenue: p.revenue })),
    breakdown: {
      bySource: breakdown.bySource,
      byType: breakdown.byType,
      byStatus: breakdown.byStatus,
    },
    items: {
      popular: perf.popular,
      weak: perf.weak,
      blockedByStock: margins.filter((m) => m.blockedByStock).map((m) => m.name),
      unavailable: margins.filter((m) => !m.isAvailable).map((m) => m.name),
      withMargins: margins.filter((m) => m.marginPercent !== null).sort((a, b) => a.marginPercent - b.marginPercent),
      costedDishesCount: margins.filter((m) => m.costCoverage !== 'none').length,
      totalDishesCount: margins.length,
    },
    inventory: {
      total: ingSummary.length,
      lowStock: ingSummary.filter((i) => i.lowStock && !i.outOfStock),
      outOfStock: ingSummary.filter((i) => i.outOfStock),
      expired: ingSummary.filter((i) => i.isExpired),
      expiringSoon: ingSummary.filter((i) => i.expiringSoon),
      costedCount: ingSummary.filter((i) => i.costPerUnit !== null).length,
    },
    feedback: {
      count: feedback.count,
      lowCount: feedback.lowCount,
      averageOverall: feedback.averageOverall,
      averageFood: feedback.averageFood,
      averageService: feedback.averageService,
      averageAmbience: feedback.averageAmbience,
      topPositiveTags: feedback.topPositiveTags,
      topNegativeTags: feedback.topNegativeTags,
      topDishes: feedback.topDishes,
      flaggedDishes: feedback.flaggedDishes,
      recentLowComments: feedback.recentLowComments,
    },
    operations: {
      liveOrdersByStatus: Object.fromEntries(liveOrders.map((x) => [x._id, x.count])),
      tablesTotal: tables.length,
      tablesOccupied: tables.filter((t) => t.status === 'occupied').length,
      ridersTotal: riders.length,
      ridersAvailable: riders.filter((r) => r.isAvailable !== false).length,
      pendingStaffRequests: pendingStaff,
    },
    catalog: {
      menuItems: margins.map((m) => ({
        id: m.id,
        name: m.name,
        price: m.price,
        isAvailable: m.isAvailable,
        estimatedCost: m.estimatedCost,
        marginPercent: m.marginPercent,
      })),
      ingredients: ingSummary.map((i) => ({
        id: i.id,
        name: i.name,
        unit: i.unit,
        quantity: i.quantity,
        reorderThreshold: i.reorderThreshold,
        costPerUnit: i.costPerUnit,
        status: i.status,
      })),
    },
  };
}

module.exports = {
  resolveRange,
  startOfDay,
  endOfDay,
  salesSummary,
  ordersBreakdown,
  itemPerformance,
  lowStock,
  feedbackSummary,
  menuMargins,
  businessSnapshot,
};
