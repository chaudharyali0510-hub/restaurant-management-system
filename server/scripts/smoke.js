// End-to-end API check on an in-memory MongoDB: node scripts/smoke.js
process.env.JWT_SECRET = 'test-secret';
const assert = require('assert');
const mongoose = require('mongoose');
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/rms-smoke-test';

(async () => {
  await mongoose.connect(URI);
  await mongoose.connection.dropDatabase();
  const seed = require('./seed');
  seed.sample = true;
  await seed();
  const server = require('../app').listen(0);
  const base = `http://localhost:${server.address().port}/api`;
  const call = async (method, path, body, token) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  let n = 0;
  const ok = (name, cond) => { assert(cond, name); console.log('PASS', ++n, name); };

  let r = await call('POST', '/auth/login', { email: 'admin@restaurant.local', password: 'wrong' });
  ok('bad login rejected', r.status === 401);
  r = await call('POST', '/auth/login', { email: 'admin@restaurant.local', password: 'ChangeMe123!' });
  ok('admin login', r.status === 200 && r.body.token && !r.body.user.password);
  const admin = r.body.token;

  r = await call('POST', '/auth/register', { name: 'Kit', email: 'k@x.com', password: 'password123', role: 'kitchen' }, admin);
  ok('admin creates staff', r.status === 201);
  r = await call('POST', '/auth/login', { email: 'k@x.com', password: 'password123' });
  const kitchen = r.body.token;
  r = await call('POST', '/auth/register', { name: 'X', email: 'x@x.com', password: 'password123', role: 'admin' }, kitchen);
  ok('non-admin cannot create staff (403)', r.status === 403);
  r = await call('GET', '/orders', null, kitchen);
  ok('kitchen role blocked from order list (403)', r.status === 403);
  r = await call('GET', '/orders');
  ok('no token -> 401', r.status === 401);

  r = await call('GET', '/menu');
  ok('public menu lists items', r.status === 200 && r.body.length === 3);
  const burger = r.body.find((i) => i.name === 'Beef Burger');
  r = await call('POST', '/menu', { name: 'Hack', price: 1, category: burger.category._id });
  ok('menu create requires auth', r.status === 401);
  r = await call('PATCH', `/menu/${burger._id}/availability`, null, admin);
  ok('toggle availability', r.status === 200 && r.body.isAvailable === false);
  r = await call('GET', '/menu');
  ok('unavailable hidden from public', r.body.length === 2);

  const customer = { name: 'Ali', phone: '+923001234567' };
  r = await call('POST', '/orders', { customer, orderType: 'pickup', items: [{ menuItem: burger._id, quantity: 1 }] });
  ok('unavailable item rejected', r.status === 400);
  const karahi = (await call('GET', '/menu')).body.find((i) => i.name === 'Chicken Karahi');
  r = await call('POST', '/orders', { customer, orderType: 'pickup', items: [{ menuItem: karahi._id, quantity: 2, price: 1 }] });
  ok('order placed with server-side price', r.status === 201 && r.body.total === 3600);
  const ref = r.body.reference;
  r = await call('POST', '/orders', { customer, orderType: 'delivery', items: [{ menuItem: karahi._id, quantity: 1 }] });
  ok('delivery needs address', r.status === 400);
  r = await call('GET', `/orders/track/${ref}`);
  ok('public tracking', r.status === 200 && r.body.status === 'pending' && !r.body.customer);
  r = await call('GET', '/orders', null, admin);
  ok('admin sees order', r.body.length === 1 && r.body[0].source === 'website');
  r = await call('PUT', `/orders/${r.body[0]._id}`, { status: 'confirmed', payment: { method: 'cash', status: 'paid' } }, admin);
  ok('status + payment update', r.body.status === 'confirmed' && r.body.payment.status === 'paid');

  // ---- Day 8: POS ----
  const posToken = (await call('POST', '/auth/register', { name: 'Cash', email: 'c@x.com', password: 'password123', role: 'cashier' }, admin)) && (await call('POST', '/auth/login', { email: 'c@x.com', password: 'password123' })).body.token;
  r = await call('POST', '/orders/pos', { orderType: 'dine-in', items: [{ menuItem: karahi._id, quantity: 1 }, { menuItem: burger._id, quantity: 1 }] }, posToken);
  ok('POS rejects unavailable item', r.status === 400);
  await call('PATCH', `/menu/${burger._id}/availability`, null, admin);
  r = await call('POST', '/orders/pos', { orderType: 'website', items: [{ menuItem: karahi._id, quantity: 1 }] }, posToken);
  ok('POS rejects bad orderType', r.status === 400);
  r = await call('POST', '/tables', { number: 1, seats: 4 }, admin);
  ok('manager/admin creates table', r.status === 201);
  const t1 = r.body._id;
  r = await call('POST', '/tables', { number: 2, seats: 2 }, admin);
  const t2 = r.body._id;
  r = await call('POST', '/tables', { number: 1 }, admin);
  ok('duplicate table number rejected', r.status === 409);
  r = await call('POST', '/tables', { number: 9 }, kitchen);
  ok('kitchen cannot create table (403)', r.status === 403);
  r = await call('POST', '/orders/pos', { orderType: 'dine-in', items: [{ menuItem: karahi._id, quantity: 1 }] }, posToken);
  ok('dine-in needs a table', r.status === 400);
  r = await call('POST', '/orders/pos', { orderType: 'dine-in', table: t1, items: [{ menuItem: karahi._id, quantity: 1 }, { menuItem: burger._id, quantity: 2 }] }, posToken);
  ok('POS dine-in order created w/o customer', r.status === 201 && r.body.source === 'pos' && r.body.total === 3700);
  const posId = r.body._id;
  r = await call('GET', '/tables', null, posToken);
  ok('table 1 now occupied by the order', r.body.find((t) => t._id === t1).status === 'occupied');
  r = await call('POST', '/orders/pos', { orderType: 'dine-in', table: t1, items: [{ menuItem: karahi._id, quantity: 1 }] }, posToken);
  ok('occupied table rejected (409)', r.status === 409);
  r = await call('PATCH', `/tables/${t1}/status`, { status: 'reserved' }, posToken);
  ok('occupied table cannot be reserved manually', r.status === 409);
  r = await call('PATCH', `/tables/${t2}/status`, { status: 'reserved' }, posToken);
  ok('cashier/waiter can reserve free table', r.status === 200 && r.body.status === 'reserved');
  r = await call('PUT', `/orders/${posId}/items`, { items: [{ menuItem: karahi._id, quantity: 3 }] }, posToken);
  ok('edit items recalculates total', r.status === 200 && r.body.total === 5400);
  r = await call('GET', `/orders/${posId}/bill`, null, posToken);
  ok('bill has lines and total', r.status === 200 && r.body.lines.length === 1 && r.body.total === 5400);
  r = await call('PUT', `/orders/${posId}`, { payment: { method: 'card', status: 'paid' } }, posToken);
  ok('cashier records payment', r.status === 200 && r.body.payment.status === 'paid');
  r = await call('PUT', `/orders/${posId}/items`, { items: [{ menuItem: karahi._id, quantity: 1 }] }, posToken);
  ok('paid order cannot be edited', r.status === 409);
  r = await call('PUT', `/orders/${posId}`, { status: 'completed' }, posToken);
  r = await call('GET', '/tables', null, posToken);
  ok('completing the order frees the table', r.body.find((t) => t._id === t1).status === 'available' && r.body.find((t) => t._id === t1).currentOrder === null);
  r = await call('POST', '/orders/pos', { orderType: 'takeaway', items: [{ menuItem: karahi._id, quantity: 1 }] }, kitchen);
  ok('kitchen cannot use POS (403)', r.status === 403);
  // ---- Day 10: kitchen ----
  r = await call('GET', '/kitchen/orders', null, kitchen);
  ok('kitchen sees only accepted orders, no customer data', r.status === 200 && r.body.every((o) => o.status !== 'pending' && !o.customer && !o.payment));
  r = await call('GET', '/kitchen/orders', null, posToken);
  ok('cashier cannot open kitchen queue (403)', r.status === 403);
  r = await call('POST', '/orders/pos', { orderType: 'takeaway', notes: 'no onions', items: [{ menuItem: karahi._id, quantity: 2 }] }, posToken);
  const kid = r.body._id;
  r = await call('GET', '/kitchen/orders', null, kitchen);
  ok('new POS order appears with notes/source', r.body.some((o) => o._id === kid && o.notes === 'no onions' && o.source === 'pos'));
  r = await call('PATCH', `/kitchen/orders/${kid}/status`, { status: 'ready' }, kitchen);
  ok('kitchen cannot skip preparing (409)', r.status === 409);
  r = await call('PATCH', `/kitchen/orders/${kid}/status`, { status: 'preparing' }, kitchen);
  ok('received -> preparing', r.status === 200 && r.body.status === 'preparing');
  r = await call('PATCH', `/kitchen/orders/${kid}/status`, { status: 'ready' }, kitchen);
  ok('preparing -> ready', r.status === 200 && r.body.status === 'ready');
  r = await call('PATCH', `/kitchen/orders/${kid}/status`, { status: 'completed' }, kitchen);
  ok('kitchen cannot complete orders (409)', r.status === 409);
  r = await call('GET', `/orders/${kid}`, null, admin);
  ok('admin view reflects kitchen status', r.body.status === 'ready');
  r = await call('GET', `/orders/track/${r.body.reference}`);
  ok('customer tracking reflects kitchen status', r.body.status === 'ready');
  // ---- Day 11: inventory, customers, employees ----
  r = await call('POST', '/inventory', { name: 'Chicken', unit: 'kg', quantity: 5, reorderThreshold: 2 }, admin);
  ok('create ingredient', r.status === 201 && r.body.lowStock === false);
  const chicken = r.body._id;
  r = await call('POST', '/inventory', { name: 'Chicken' }, admin);
  ok('duplicate ingredient rejected', r.status === 409);
  r = await call('GET', '/inventory', null, posToken);
  ok('cashier cannot see inventory (403)', r.status === 403);
  r = await call('PUT', `/menu/${karahi._id}`, { ingredients: [{ ingredient: chicken, quantity: 1.5 }] }, admin);
  ok('link ingredient to menu item', r.status === 200 && r.body.ingredients.length === 1);
  r = await call('POST', '/orders/pos', { orderType: 'takeaway', items: [{ menuItem: karahi._id, quantity: 2 }] }, posToken);
  const sid = r.body._id;
  r = await call('PATCH', `/kitchen/orders/${sid}/status`, { status: 'preparing' }, kitchen);
  r = await call('GET', '/inventory', null, admin);
  ok('stock deducted when preparation starts (5 - 3 = 2, low)', r.body.items[0].quantity === 2 && r.body.summary.lowStock === 1);
  await call('PATCH', `/kitchen/orders/${sid}/status`, { status: 'ready' }, kitchen);
  await call('PUT', `/orders/${sid}`, { status: 'completed' }, admin);
  r = await call('GET', '/inventory', null, admin);
  ok('stock not deducted twice', r.body.items[0].quantity === 2);
  r = await call('POST', `/inventory/${chicken}/adjust`, { delta: -10 }, admin);
  ok('cannot adjust below zero', r.status === 400);
  r = await call('POST', `/inventory/${chicken}/adjust`, { delta: 8 }, admin);
  ok('restock adjusts quantity', r.body.quantity === 10);
  r = await call('GET', '/customers?q=3001234', null, admin);
  ok('customer auto-created with stats', r.status === 200 && r.body.length === 1 && r.body[0].orders >= 1 && r.body[0].totalSpent >= 3600);
  r = await call('GET', `/customers/${r.body[0]._id}`, null, posToken);
  ok('customer history for cashier', r.status === 200 && r.body.history.length >= 1);
  r = await call('GET', '/customers', null, kitchen);
  ok('kitchen cannot view customers (403)', r.status === 403);
  r = await call('POST', '/employees', { name: 'Waiter A', email: 'w@x.com', password: 'password123', role: 'waiter', position: 'Head waiter', phone: '0300' }, admin);
  ok('admin creates employee profile', r.status === 201 && r.body.position === 'Head waiter');
  const empId = r.body._id;
  r = await call('PUT', `/employees/${empId}`, { isActive: false }, admin);
  ok('deactivate employee', r.body.isActive === false);
  r = await call('POST', '/auth/login', { email: 'w@x.com', password: 'password123' });
  ok('deactivated employee cannot log in', r.status === 401);
  r = await call('PUT', `/employees/${empId}`, { role: 'admin' }, posToken);
  ok('non-admin cannot change roles (403)', r.status === 403);
  // ---- Day 12: reports, AI stub, n8n webhook ----
  r = await call('GET', '/reports/sales', null, admin);
  ok('sales report returns real totals', r.status === 200 && r.body.orders >= 4 && r.body.revenue >= 16200 && Array.isArray(r.body.byDay));
  r = await call('GET', '/reports/orders', null, admin);
  ok('orders breakdown by source & status', r.status === 200 && r.body.bySource.website && r.body.bySource.pos);
  r = await call('GET', '/reports/items', null, admin);
  ok('item performance lists popular & weak', r.status === 200 && r.body.popular[0].name === 'Chicken Karahi' && r.body.weak.length > 0);
  r = await call('GET', '/reports/sales', null, posToken);
  ok('cashier blocked from reports (403)', r.status === 403);
  r = await call('POST', '/ai/ask', { question: 'What are today sales?' }, admin);
  ok('AI stub answers sales from real DB', r.status === 200 && r.body.stub === true && r.body.intent === 'sales' && r.body.data.orders >= 4);
  r = await call('POST', '/ai/ask', { question: 'Show best selling items this week' }, admin);
  ok('AI stub answers best sellers', r.status === 200 && r.body.intent === 'best_sellers' && r.body.data[0].name === 'Chicken Karahi');
  await call('POST', '/inventory', { name: 'Tomatoes', unit: 'kg', quantity: 1, reorderThreshold: 3 }, admin);
  r = await call('POST', '/ai/ask', { question: 'Which items are low stock?' }, admin);
  ok('AI stub proposes reorder with requiresApproval', r.status === 200 && r.body.intent === 'low_stock' && r.body.proposedActions.some((a) => a.ingredient === 'Tomatoes' && a.requiresApproval === true));
  r = await call('POST', '/ai/ask', { question: 'Compare order sources' }, admin);
  ok('AI stub compares order sources', r.status === 200 && r.body.intent === 'order_sources' && r.body.data.website && r.body.data.pos);
  r = await call('POST', '/ai/ask', { question: 'sales?' }, kitchen);
  ok('kitchen blocked from AI assistant (403)', r.status === 403);
  const http = require('http');
  let webhookHit = null;
  const hookSrv = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => { webhookHit = JSON.parse(b); res.end('ok'); });
  });
  await new Promise((res) => hookSrv.listen(0, res));
  process.env.N8N_WEBHOOK_URL = `http://127.0.0.1:${hookSrv.address().port}/hook`;
  await call('POST', '/orders/pos', { orderType: 'takeaway', items: [{ menuItem: karahi._id, quantity: 1 }] }, posToken);
  await new Promise((res) => setTimeout(res, 150));
  ok('n8n webhook receives new order payload', webhookHit && webhookHit.event === 'order.created' && webhookHit.source === 'pos');
  delete process.env.N8N_WEBHOOK_URL;
  hookSrv.close();
  console.log(`\nAll ${n} checks passed`);
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });







