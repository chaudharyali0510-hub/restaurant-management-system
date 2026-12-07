// End-to-end API check on local MongoDB: node scripts/smoke.js
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters-for-hs256';
const fs = require('fs');
const path = require('path');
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
  const karahi = (await call('GET', '/menu')).body.find((i) => i.name === 'Chicken Karahi');
  r = await call('POST', '/orders', { customer, orderType: 'pickup', items: [{ menuItem: karahi._id, quantity: 1 }] });
  ok('unauthenticated website order rejected (401)', r.status === 401);
  r = await call('POST', '/auth/signup', { name: 'Ali', email: 'ali@cust.local', password: 'password123', phone: '+923001234567', role: 'admin' });
  ok('customer signup forces role=customer', r.status === 201 && r.body.token && r.body.user.role === 'customer');
  const custToken = r.body.token;
  r = await call('GET', '/orders', null, custToken);
  ok('customer blocked from staff order list (403)', r.status === 403);
  r = await call('GET', '/employees', null, admin);
  ok('customers excluded from employee directory', r.status === 200 && r.body.every((u) => u.role !== 'customer'));
  r = await call('POST', '/orders', { customer, orderType: 'pickup', items: [{ menuItem: burger._id, quantity: 1 }] }, custToken);
  ok('unavailable item rejected', r.status === 400);
  r = await call('POST', '/orders', { customer, orderType: 'pickup', items: [{ menuItem: karahi._id, quantity: 2, price: 1 }] }, custToken);
  ok('order placed with server-side price', r.status === 201 && r.body.total === 3600);
  const ref = r.body.reference;
  r = await call('GET', '/orders/my', null, custToken);
  ok('customer can view own orders', r.status === 200 && r.body.length === 1 && r.body[0].reference === ref);
  r = await call('POST', '/orders', { customer, orderType: 'delivery', items: [{ menuItem: karahi._id, quantity: 1 }] }, custToken);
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
  r = await call('PUT', `/orders/${posId}`, { status: 'cancelled' }, posToken);
  ok('paid order cannot be cancelled (409)', r.status === 409);
  r = await call('PUT', `/orders/${posId}`, { status: 'completed' }, posToken);
  ok('order cannot be completed before kitchen marks ready (409)', r.status === 409);
  await call('PATCH', `/kitchen/orders/${posId}/status`, { status: 'preparing' }, kitchen);
  await call('PATCH', `/kitchen/orders/${posId}/status`, { status: 'ready' }, kitchen);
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
  r = await call('PATCH', `/kitchen/orders/${kid}/status`, { status: 'preparing' }, admin);
  ok('admin cannot mark order preparing in kitchen (403)', r.status === 403);
  r = await call('PUT', `/orders/${kid}`, { status: 'preparing' }, admin);
  ok('admin cannot mark order preparing in orders (403)', r.status === 403);
  r = await call('PUT', `/orders/${kid}`, { status: 'ready' }, posToken);
  ok('cashier cannot mark order ready (403)', r.status === 403);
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
  // Website order starts pending (no deduction yet), then deducts immediately when confirmed
  r = await call('POST', '/orders', { customer, orderType: 'pickup', items: [{ menuItem: karahi._id, quantity: 2 }] }, custToken);
  const pendingRef = r.body.reference;
  const pendingOrder = (await call('GET', '/orders', null, admin)).body.find((o) => o.reference === pendingRef);
  r = await call('GET', '/inventory', null, admin);
  ok('pending website order does not deduct stock yet', r.body.items[0].quantity === 5);
  await call('PUT', `/orders/${pendingOrder._id}`, { status: 'confirmed' }, admin);
  r = await call('GET', '/inventory', null, admin);
  ok('stock deducted on order confirmation (5 - 3 = 2, low)', r.body.items[0].quantity === 2 && r.body.summary.lowStock === 1);
  await call('PATCH', `/kitchen/orders/${pendingOrder._id}/status`, { status: 'preparing' }, kitchen);
  await call('PATCH', `/kitchen/orders/${pendingOrder._id}/status`, { status: 'ready' }, kitchen);
  r = await call('PUT', `/orders/${pendingOrder._id}`, { status: 'completed' }, admin);
  ok('cannot complete unpaid order (400)', r.status === 400);
  r = await call('PUT', `/orders/${pendingOrder._id}`, { status: 'completed', payment: { method: 'cash', status: 'paid' } }, admin);
  ok('order completes once payment is recorded', r.status === 200 && r.body.status === 'completed' && r.body.payment.status === 'paid');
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
  // Waiter cannot see website orders; Manager staff is read-only + request workflow
  await call('PUT', `/employees/${empId}`, { isActive: true }, admin);
  const waiterToken = (await call('POST', '/auth/login', { email: 'w@x.com', password: 'password123' })).body.token;
  r = await call('GET', '/orders', null, waiterToken);
  ok('waiter does not see website orders', r.status === 200 && r.body.every((o) => o.source !== 'website'));
  const webOrder = (await call('GET', '/orders?source=website', null, admin)).body[0];
  r = await call('GET', `/orders/${webOrder._id}`, null, waiterToken);
  ok('waiter blocked from website order by id (403)', r.status === 403);
  await call('POST', '/employees', { name: 'Mgr', email: 'm@x.com', password: 'password123', role: 'manager' }, admin);
  const mgrToken = (await call('POST', '/auth/login', { email: 'm@x.com', password: 'password123' })).body.token;
  r = await call('POST', '/employees', { name: 'No', email: 'no@x.com', password: 'password123', role: 'waiter' }, mgrToken);
  ok('manager cannot directly create staff (403)', r.status === 403);
  r = await call('DELETE', `/employees/${empId}`, null, mgrToken);
  ok('manager cannot directly delete staff (403)', r.status === 403);
  r = await call('POST', '/employees/requests', { action: 'add', payload: { name: 'New Waiter', email: 'nw@x.com', role: 'waiter' }, reason: 'Busy weekend' }, mgrToken);
  ok('manager submits staff add request', r.status === 201 && r.body.status === 'pending');
  const reqId = r.body._id;
  r = await call('PATCH', `/employees/requests/${reqId}`, { decision: 'approved', password: 'password123' }, mgrToken);
  ok('manager cannot approve own request (403)', r.status === 403);
  r = await call('PATCH', `/employees/requests/${reqId}`, { decision: 'approved', password: 'password123', reviewNote: 'Agreed' }, admin);
  ok('admin approves request and creates employee', r.status === 200 && r.body.status === 'approved');
  r = await call('POST', '/auth/login', { email: 'nw@x.com', password: 'password123' });
  ok('approved employee can log in', r.status === 200 && r.body.user.role === 'waiter');
  const nwId = r.body.user._id;
  r = await call('DELETE', `/employees/${nwId}`, null, admin);
  ok('admin can delete staff directly', r.status === 200);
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
  process.env.N8N_WEBHOOK_SECRET = 'smoke-test-n8n-secret-0123456789abcdef'; // webhook now requires a signing secret (F-10)
  await call('POST', '/orders/pos', { orderType: 'takeaway', items: [{ menuItem: karahi._id, quantity: 1 }] }, posToken);
  await new Promise((res) => setTimeout(res, 150));
  ok('n8n webhook receives new order payload', webhookHit && webhookHit.event === 'order.created' && webhookHit.source === 'pos');
  delete process.env.N8N_WEBHOOK_URL;
  delete process.env.N8N_WEBHOOK_SECRET;
  hookSrv.close();
  // ---- Delivery Riders module ----
  const r1 = (await call('POST', '/employees', { name: 'Rider One', email: 'r1@x.com', password: 'password123', role: 'rider', phone: '+923001111111' }, admin)).body;
  const r2 = (await call('POST', '/employees', { name: 'Rider Two', email: 'r2@x.com', password: 'password123', role: 'rider', phone: '+923002222222' }, admin)).body;
  const r1Token = (await call('POST', '/auth/login', { email: 'r1@x.com', password: 'password123' })).body.token;
  const r2Token = (await call('POST', '/auth/login', { email: 'r2@x.com', password: 'password123' })).body.token;
  r = await call('POST', '/orders', { customer: { name: 'Ali', phone: '+923001234567', address: 'House 12, DHA' }, orderType: 'delivery', items: [{ menuItem: karahi._id, quantity: 1 }] }, custToken);
  const delRef = r.body.reference;
  const delOrder = (await call('GET', '/orders', null, admin)).body.find((o) => o.reference === delRef);
  r = await call('GET', '/riders', null, mgrToken);
  ok('manager sees available riders and unassigned delivery order', r.status === 200 && r.body.available.length === 2 && r.body.unavailable.length === 0 && r.body.unassignedOrders.some((o) => o._id === delOrder._id));
  r = await call('POST', '/riders/assign', { orderId: delOrder._id, riderId: r1._id }, mgrToken);
  ok('manager assigns delivery order to rider 1', r.status === 200 && r.body.rider._id === r1._id && r.body.deliveryStatus === 'assigned');
  r = await call('POST', '/riders/assign', { orderId: delOrder._id, riderId: r2._id }, mgrToken);
  ok('duplicate assignment to another rider rejected (409)', r.status === 409);
  r = await call('GET', '/riders/my-orders', null, r1Token);
  ok('rider 1 sees assigned order', r.status === 200 && r.body.orders.length === 1 && r.body.orders[0]._id === delOrder._id);
  r = await call('GET', '/riders/my-orders', null, r2Token);
  ok('rider 2 does not see rider 1 order', r.status === 200 && r.body.orders.length === 0);
  r = await call('PATCH', '/riders/me/availability', { isAvailable: false, reason: '' }, r2Token);
  ok('rider unavailable requires reason (400)', r.status === 400);
  r = await call('PATCH', '/riders/me/availability', { isAvailable: false, reason: 'Bike puncture' }, r2Token);
  ok('rider marks self unavailable with reason', r.status === 200 && r.body.isAvailable === false && r.body.unavailabilityReason === 'Bike puncture');
  r = await call('GET', '/riders', null, mgrToken);
  ok('manager sees rider 2 in unavailable tab with reason', r.body.available.length === 1 && r.body.unavailable.length === 1 && r.body.unavailable[0].unavailabilityReason === 'Bike puncture');
  r = await call('PATCH', `/riders/orders/${delOrder._id}/delivery-status`, { deliveryStatus: 'picked_up' }, r2Token);
  ok('other rider cannot update order status (403)', r.status === 403);
  r = await call('PATCH', `/riders/orders/${delOrder._id}/delivery-status`, { deliveryStatus: 'picked_up' }, r1Token);
  ok('rider cannot pick up order before kitchen marks ready (409)', r.status === 409);
  await call('PUT', `/orders/${delOrder._id}`, { status: 'confirmed' }, admin);
  await call('PATCH', `/kitchen/orders/${delOrder._id}/status`, { status: 'preparing' }, kitchen);
  await call('PATCH', `/kitchen/orders/${delOrder._id}/status`, { status: 'ready' }, kitchen);
  r = await call('PATCH', `/riders/orders/${delOrder._id}/delivery-status`, { deliveryStatus: 'picked_up' }, r1Token);
  ok('assigned rider marks picked_up once ready', r.status === 200 && r.body.deliveryStatus === 'picked_up');
  r = await call('PUT', `/orders/${delOrder._id}`, { payment: { method: 'card', status: 'paid' } }, mgrToken);
  ok('manager cannot change payment on website delivery order (403)', r.status === 403);
  r = await call('PUT', `/orders/${delOrder._id}`, { status: 'completed' }, admin);
  ok('staff cannot complete website delivery order directly (403)', r.status === 403);
  r = await call('PATCH', `/riders/orders/${delOrder._id}/delivery-status`, { deliveryStatus: 'delivered' }, r1Token);
  ok('assigned rider confirms customer payment & marks delivered -> completes order', r.status === 200 && r.body.deliveryStatus === 'delivered' && r.body.status === 'completed' && r.body.payment.status === 'paid');
  r = await call('GET', '/orders', null, r1Token);
  ok('rider blocked from general staff orders (403)', r.status === 403);
  // Category full CRUD
  r = await call('POST', '/categories', { name: 'Desserts', description: 'Sweet dishes', sortOrder: 3 }, admin);
  ok('create category', r.status === 201 && r.body.name === 'Desserts');
  const catId = r.body._id;
  r = await call('PUT', `/categories/${catId}`, { name: 'Traditional Desserts', description: 'Kheer & Halwa', sortOrder: 4 }, admin);
  ok('update category', r.status === 200 && r.body.name === 'Traditional Desserts');
  r = await call('DELETE', `/categories/${catId}`, null, admin);
  ok('delete empty category', r.status === 200);
  r = await call('DELETE', `/categories/${burger.category._id}`, null, admin);
  ok('cannot delete category with menu items (409)', r.status === 409);
  // Portion sizes & add-ons (pizza stuffing/toppings, desi karahi sizes)
  r = await call(
    'POST',
    '/menu',
    {
      name: 'Fajita Pizza',
      category: burger.category._id,
      portions: [
        { label: 'Small (9")', price: 900 },
        { label: 'Large (15")', price: 1800 },
      ],
      addons: [
        { group: 'Stuffing', name: 'Cheese Crust', price: 300 },
        { group: 'Toppings', name: 'Olives', price: 150 },
      ],
    },
    admin
  );
  ok('create menu item with portion sizes & add-ons', r.status === 201 && r.body.price === 900 && r.body.portions.length === 2 && r.body.addons.length === 2);
  const pizza = r.body;
  r = await call('POST', '/orders', { customer, orderType: 'pickup', items: [{ menuItem: pizza._id, quantity: 1 }] }, custToken);
  ok('order rejects customizable item without portion (400)', r.status === 400);
  r = await call('POST', '/orders', { customer, orderType: 'pickup', items: [{ menuItem: pizza._id, portion: 'Large (15")', addons: ['Cheese Crust', 'Olives'], quantity: 2 }] }, custToken);
  ok('order calculates server-side portion + add-ons price', r.status === 201 && r.body.total === (1800 + 300 + 150) * 2);
  r = await call('POST', '/orders', { customer, orderType: 'pickup', items: [{ menuItem: pizza._id, portion: 'Large (15")', addons: ['Gold Flakes'], quantity: 1 }] }, custToken);
  ok('order rejects unknown add-on (400)', r.status === 400);
  // Admin-configurable differential tax for cash vs card
  r = await call('PUT', '/settings', { tax: { cash: 16, card: 5 } }, mgrToken);
  ok('manager cannot change tax settings (403)', r.status === 403);
  r = await call('PUT', '/settings', { tax: { cash: 16, card: 5 } }, admin);
  ok('admin configures different cash (16%) & card (5%) tax', r.status === 200 && r.body.tax.cash === 16 && r.body.tax.card === 5);
  const taxOrder = (await call('POST', '/orders/pos', { orderType: 'takeaway', items: [{ menuItem: karahi._id, quantity: 1 }] }, posToken)).body;
  r = await call('PUT', `/orders/${taxOrder._id}`, { payment: { method: 'cash', status: 'paid' } }, posToken);
  ok('cash payment applies 16% tax to total', r.status === 200 && r.body.taxRate === 16 && r.body.taxAmount === Math.round(1800 * 0.16) && r.body.total === 1800 + Math.round(1800 * 0.16));
  const taxOrder2 = (await call('POST', '/orders/pos', { orderType: 'takeaway', items: [{ menuItem: karahi._id, quantity: 1 }] }, posToken)).body;
  r = await call('PUT', `/orders/${taxOrder2._id}`, { payment: { method: 'card', status: 'paid' } }, posToken);
  ok('card payment applies 5% tax to total', r.status === 200 && r.body.taxRate === 5 && r.body.taxAmount === Math.round(1800 * 0.05) && r.body.total === 1800 + Math.round(1800 * 0.05));
  r = await call('GET', `/orders/${taxOrder2._id}/bill`, null, posToken);
  ok('bill includes taxRate and taxAmount', r.status === 200 && r.body.taxRate === 5 && r.body.taxAmount === 90);
  r = await call('POST', '/orders', { customer, orderType: 'pickup', paymentMethod: 'cash', items: [{ menuItem: karahi._id, quantity: 1 }] }, custToken);
  ok('website cash order includes 16% tax in total', r.status === 201 && r.body.taxRate === 16 && r.body.taxAmount === 288 && r.body.total === 2088);
  r = await call('POST', '/orders', { customer, orderType: 'pickup', paymentMethod: 'card', items: [{ menuItem: karahi._id, quantity: 1 }] }, custToken);
  ok('website card order includes 5% tax in total', r.status === 201 && r.body.taxRate === 5 && r.body.taxAmount === 90 && r.body.total === 1890);
  // Out-of-stock / insufficient ingredient blocking + Inventory summary counts
  const egg = (await call('POST', '/inventory', { name: 'Eggs', unit: 'pcs', quantity: 0, reorderThreshold: 10, storageLocation: 'Freezer' }, admin)).body;
  await call('POST', '/inventory', { name: 'Old Pasta', unit: 'kg', quantity: 5, reorderThreshold: 2, storageLocation: 'Pantry', expiryDate: '2020-01-01' }, admin);
  const eggDish = (await call('POST', '/menu', { name: 'Omelette', price: 300, category: burger.category._id, ingredients: [{ ingredient: egg._id, quantity: 2 }] }, admin)).body;
  r = await call('GET', '/menu');
  ok('public menu marks item with 0-stock ingredient as inStock=false', r.body.find((i) => i._id === eggDish._id).inStock === false);
  r = await call('POST', '/orders', { customer, orderType: 'pickup', items: [{ menuItem: eggDish._id, quantity: 1 }] }, custToken);
  ok('website order rejected when ingredient is out of stock (400)', r.status === 400);
  r = await call('POST', '/orders/pos', { orderType: 'takeaway', items: [{ menuItem: eggDish._id, quantity: 1 }] }, posToken);
  ok('POS order rejected when ingredient is out of stock (400)', r.status === 400);
  r = await call('GET', '/inventory', null, admin);
  ok('inventory summary counts outOfStock & expired items', r.body.summary.outOfStock >= 1 && r.body.summary.expired >= 1);

  // ---- Security Remediation Phase 1 Verification (F-01 to F-05) ----
  // F-01: public menu strips internal ingredients; ?all=true restricted to manager/admin
  r = await call('GET', '/menu');
  ok('F-01: public menu strips internal ingredients', r.status === 200 && r.body.every((i) => i.ingredients === undefined));
  r = await call('GET', '/menu?all=true', null, custToken);
  ok('F-01: customer blocked from /menu?all=true (403)', r.status === 403);
  r = await call('GET', '/menu?all=true', null, mgrToken);
  ok('F-01: manager can access /menu?all=true with ingredients', r.status === 200 && r.body.some((i) => Array.isArray(i.ingredients) && i.ingredients.length > 0));

  // F-02: NoSQL injection rejected & employees?role=customer blocked
  r = await call('GET', '/menu?category[$ne]=null');
  ok('F-02: NoSQL operator in menu query rejected (400)', r.status === 400);
  r = await call('GET', '/orders?status[$ne]=cancelled', null, admin);
  ok('F-02: NoSQL operator in orders query rejected (400)', r.status === 400);
  r = await call('POST', '/auth/login', { email: { $ne: '' }, password: 'x' });
  ok('F-02: NoSQL operator in login body rejected (400)', r.status === 400);
  r = await call('GET', '/employees?role=customer', null, mgrToken);
  ok('F-02: manager cannot query customer role via /employees (400)', r.status === 400);

  // F-03: HttpOnly cookie, CSRF header check, server-side logout & password-change revocation
  const loginRes = await fetch(base + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ali@cust.local', password: 'password123' }),
  });
  const setCookie = loginRes.headers.get('set-cookie') || '';
  ok('F-03: login sets HttpOnly bazm_token cookie', setCookie.includes('bazm_token=') && /httponly/i.test(setCookie));
  const cookiePair = setCookie.split(';')[0];
  const csrfFail = await fetch(base + '/auth/logout', { method: 'POST', headers: { Cookie: cookiePair } });
  ok('F-03: cookie-auth mutating request without CSRF header rejected (403)', csrfFail.status === 403);
  const { token: revToken } = await loginRes.json();
  r = await call('POST', '/auth/logout', null, revToken);
  ok('F-03: server-side logout succeeds', r.status === 200);
  r = await call('GET', '/auth/me', null, revToken);
  ok('F-03: revoked token rejected after logout (401)', r.status === 401);
  const tmpUser = (await call('POST', '/employees', { name: 'RevTest', email: 'rev@x.com', password: 'password123', role: 'waiter' }, admin)).body;
  const tmpToken = (await call('POST', '/auth/login', { email: 'rev@x.com', password: 'password123' })).body.token;
  await call('PUT', `/users/${tmpUser._id}`, { password: 'newpassword123' }, admin);
  r = await call('GET', '/auth/me', null, tmpToken);
  ok('F-03: password change revokes existing JWT (401)', r.status === 401);

  // F-04: password length <= 72, per-account brute-force cooldown, prod seed check
  r = await call('POST', '/auth/signup', { name: 'Long', email: 'long@x.com', phone: '+923009999999', password: 'a'.repeat(73) });
  ok('F-04: password > 72 chars rejected (400)', r.status === 400);
  for (let i = 0; i < 5; i++) {
    await call('POST', '/auth/login', { email: 'rev@x.com', password: 'wrongpassword' });
  }
  r = await call('POST', '/auth/login', { email: 'rev@x.com', password: 'wrongpassword' });
  ok('F-04: per-account progressive cooldown triggers after 5 failures (429)', r.status === 429);
  const prevEnv = process.env.NODE_ENV;
  const prevAdminPass = process.env.ADMIN_PASSWORD;
  process.env.NODE_ENV = 'production';
  delete process.env.ADMIN_PASSWORD;
  let prodSeedBlocked = false;
  try { await seed(); } catch { prodSeedBlocked = true; }
  process.env.NODE_ENV = prevEnv;
  if (prevAdminPass !== undefined) process.env.ADMIN_PASSWORD = prevAdminPass;
  ok('F-04: production seed refuses default admin password', prodSeedBlocked);

  // F-05: upload magic bytes, Sharp WebP re-encode, orphan cleanup, 100kb global limit
  const fakePng = 'data:image/png;base64,' + Buffer.from('not-a-real-png-file-payload').toString('base64');
  r = await call('POST', '/categories/upload', { dataUrl: fakePng }, admin);
  ok('F-05: upload rejects disguised non-image bytes (400)', r.status === 400);
  const realPng1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  r = await call('POST', '/categories/upload', { dataUrl: realPng1x1 }, admin);
  ok('F-05: upload validates & re-encodes real PNG to WebP', r.status === 201 && r.body.url.endsWith('.webp'));
  const uploadedFile = path.join(__dirname, '..', r.body.url);
  const upCat = (await call('POST', '/categories', { name: 'UploadCat', image: r.body.url }, admin)).body;
  await call('DELETE', `/categories/${upCat._id}`, null, admin);
  await new Promise((res) => setTimeout(res, 100));
  ok('F-05: deleting category cleans up uploaded file from disk', !fs.existsSync(uploadedFile));
  const bigBody = await fetch(base + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'a@b.com', password: 'x', junk: 'A'.repeat(150 * 1024) }),
  });
  ok('F-05: global JSON limit blocks > 100kb on non-upload routes (413)', bigBody.status === 413);

  // ---- Order-linked Dine-in QR Feedback + AI Advisor ----
  const fbTable = (await call('POST', '/tables', { number: 99, seats: 4 }, admin)).body;
  const fbOrderRes = await call('POST', '/orders/pos', {
    orderType: 'dine-in',
    table: fbTable._id,
    items: [{ menuItem: karahi._id, quantity: 1 }],
  }, posToken);
  const fbOrder = fbOrderRes.body;
  ok('dine-in POS order gets feedbackToken automatically', fbOrderRes.status === 201 && Boolean(fbOrder.feedbackToken));

  r = await call('GET', `/orders/${fbOrder._id}/bill`, null, posToken);
  ok('dine-in bill includes feedback QR data URL', r.status === 200 && r.body.feedback && r.body.feedback.qrDataUrl.startsWith('data:image/png;base64,'));

  r = await call('GET', `/orders/${fbOrder._id}/feedback-qr`, null, posToken);
  ok('staff can fetch on-screen feedback QR for dine-in order', r.status === 200 && r.body.url.includes(fbOrder.feedbackToken) && r.body.submitted === false);

  r = await call('GET', `/feedback/token/${fbOrder.feedbackToken}`);
  ok('public feedback token returns open order summary without auth', r.status === 200 && r.body.status === 'open' && r.body.reference === fbOrder.reference && r.body.items.length === 1);

  r = await call('POST', `/feedback/token/${fbOrder.feedbackToken}`, {
    overallRating: 2,
    ratings: { food: 4, service: 2, ambience: 4 },
    tags: ['great_taste', 'slow_service'],
    itemRatings: [{ menuItem: karahi._id, sentiment: 'up' }],
    comment: 'Karahi tasted great but took 35 minutes to arrive.',
  });
  ok('public customer submits dine-in feedback (201)', r.status === 201 && Boolean(r.body.feedbackId));

  r = await call('POST', `/feedback/token/${fbOrder.feedbackToken}`, { overallRating: 5 });
  ok('duplicate feedback submission rejected (409)', r.status === 409);

  r = await call('GET', `/feedback/token/${fbOrder.feedbackToken}`);
  ok('re-opening submitted feedback link shows status=submitted', r.status === 200 && r.body.status === 'submitted');

  r = await call('GET', '/feedback', null, admin);
  ok('manager/admin lists feedback with summary metrics', r.status === 200 && r.body.reviews.length === 1 && r.body.summary.count === 1 && r.body.summary.averageOverall === 2);

  r = await call('GET', '/reports/feedback', null, admin);
  ok('reports/feedback returns aggregated tags and dish sentiment', r.status === 200 && r.body.topNegativeTags[0].tag === 'slow_service' && r.body.topDishes[0].name === karahi.name);

  r = await call('POST', '/ai/ask', { question: 'How is customer feedback this month?' }, admin);
  ok('AI advisor answers customer feedback query from live DB', r.status === 200 && r.body.intent === 'feedback' && r.body.text.includes('2/5') && r.body.text.includes('slow service'));

  console.log(`\nAll ${n} checks passed`);
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });







