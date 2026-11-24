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

  console.log(`\nAll ${n} checks passed`);
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });



