// Security Remediation Phase 2 tests (F-07 .. F-12): node scripts/phase2-tests.js
// Runs against a local throw-away database (never production data). The Phase 1 / regression suite is scripts/smoke.js.
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters-for-hs256';
// Tiny limits so rate limiting can be exercised quickly (read when the app modules load).
process.env.RATE_LIMIT_TRACK_PER_15MIN = '5';
process.env.RATE_LIMIT_AI_PER_MIN = '3';
process.env.RATE_LIMIT_UPLOAD_PER_15MIN = '3';
process.env.RATE_LIMIT_PUBLIC_PER_MIN = '10';
process.env.RATE_LIMIT_GLOBAL_PER_MIN = '400';
process.env.CLIENT_URL = 'http://localhost:3000';

const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const mongoose = require('mongoose');
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/rms-phase2-test';

// Capture audit log lines (and warnings) emitted by the server.
const auditLines = [];
const warnings = [];
const origLog = console.log;
console.log = (...a) => {
  const s = a.join(' ');
  if (s.includes('"type":"audit"')) auditLines.push(JSON.parse(s));
  else origLog(...a);
};
const origWarn = console.warn;
console.warn = (...a) => warnings.push(a.join(' '));

(async () => {
  await mongoose.connect(URI);
  await mongoose.connection.dropDatabase();
  const seed = require('./seed');
  seed.sample = true;
  await seed();

  const Ingredient = require('../models/Ingredient');
  const MenuItem = require('../models/MenuItem');
  const Order = require('../models/Order');
  const Category = require('../models/Category');
  const { deductStock, supportsTransactions } = require('../utils/services');
  const { isSafeUrl } = require('../utils/url');
  const { validateEnv } = require('../config');
  const { buildRequest, sign, notifyOrder } = require('../integrations/n8n/notify');
  const authRoutes = require('../routes/auth');

  const server = require('../app').listen(0);
  const base = `http://localhost:${server.address().port}/api`;
  const call = async (method, path, body, token, headers = {}) => {
    const r = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...headers },
      body: body && JSON.stringify(body),
    });
    return { status: r.status, body: await r.json().catch(() => ({})), headers: r.headers };
  };
  let n = 0;
  const ok = (name, cond) => {
    assert(cond, name);
    origLog('PASS', ++n, name);
  };

  let r = await call('POST', '/auth/login', { email: 'admin@restaurant.local', password: 'ChangeMe123!' });
  const admin = r.body.token;
  assert(admin, 'admin login');

  // ================= F-07: atomic stock deduction =================
  origLog('# F-07 inventory race conditions (transactions supported by this MongoDB: %s)', await supportsTransactions());
  const cat = await Category.create({ name: 'RaceCat' });
  const flour = await Ingredient.create({ name: 'RaceFlour', quantity: 10 });
  const dish = await MenuItem.create({ name: 'RaceDish', price: 100, category: cat._id, ingredients: [{ ingredient: flour._id, quantity: 3 }] });
  const mkOrder = (qty = 1) =>
    Order.create({ reference: 'RACE-' + crypto.randomBytes(4).toString('hex'), source: 'pos', orderType: 'takeaway', items: [{ menuItem: dish._id, name: 'RaceDish', price: 100, quantity: qty }], status: 'confirmed' });

  // (a) the same order processed 12x concurrently must deduct exactly once.
  let o = await mkOrder(1);
  const copies = await Promise.all(Array.from({ length: 12 }, () => Order.findById(o._id)));
  await Promise.all(copies.map((c) => deductStock(c)));
  let f = await Ingredient.findById(flour._id);
  ok('F-07: same order deducted exactly once under 12 concurrent calls (10 - 3 = 7)', f.quantity === 7);
  ok('F-07: order flagged stockDeducted exactly once', (await Order.findById(o._id)).stockDeducted === true);

  // (b) 2 more distinct orders concurrently: no lost updates (7 - 3 - 3 = 1).
  const two = await Promise.all([mkOrder(1), mkOrder(1)]);
  await Promise.all(two.map((x) => deductStock(x)));
  f = await Ingredient.findById(flour._id);
  ok('F-07: concurrent distinct orders produce exact total (no lost update)', f.quantity === 1);

  // (c) overselling: 8 concurrent orders demand 24 but only 1 left -> clamps to 0, never negative.
  const many = await Promise.all(Array.from({ length: 8 }, () => mkOrder(1)));
  await Promise.all(many.map((x) => deductStock(x)));
  f = await Ingredient.findById(flour._id);
  ok('F-07: stock never negative when concurrent orders exceed stock', f.quantity === 0);

  // (d) failure releases the claim (no partial/"phantom" deduction flag) so it can be retried.
  const bad = await mkOrder(1);
  const realBulk = Ingredient.collection.bulkWrite;
  Ingredient.collection.bulkWrite = async () => { throw new Error('simulated db failure'); };
  let threw = false;
  try { await deductStock(await Order.findById(bad._id)); } catch { threw = true; }
  Ingredient.collection.bulkWrite = realBulk;
  ok('F-07: failed deduction surfaces the error and releases the claim', threw && (await Order.findById(bad._id)).stockDeducted === false);
  await Ingredient.updateOne({ _id: flour._id }, { quantity: 9 });
  await deductStock(await Order.findById(bad._id));
  ok('F-07: retry after failure deducts correctly', (await Ingredient.findById(flour._id)).quantity === 6);

  // (e) manual adjust endpoint is atomic: 5 in stock, 12 concurrent -1 adjustments -> exactly 5 succeed.
  const salt = await Ingredient.create({ name: 'RaceSalt', quantity: 5 });
  const adj = await Promise.all(Array.from({ length: 12 }, () => call('POST', `/inventory/${salt._id}/adjust`, { delta: -1 }, admin)));
  const okCount = adj.filter((x) => x.status === 200).length;
  const rejected = adj.filter((x) => x.status === 400).length;
  ok('F-07: concurrent adjustments: exactly 5 succeed, 7 rejected cleanly (400)', okCount === 5 && rejected === 7);
  ok('F-07: adjusted stock ends at exactly 0 (not negative)', (await Ingredient.findById(salt._id)).quantity === 0);
  r = await call('POST', `/inventory/${salt._id}/adjust`, { delta: -1 }, admin);
  ok('F-07: insufficient stock returns clean 400 message', r.status === 400 && /below zero/i.test(r.body.message));
  r = await call('POST', `/inventory/${new mongoose.Types.ObjectId()}/adjust`, { delta: -1 }, admin);
  ok('F-07: adjust unknown ingredient returns 404', r.status === 404);
  r = await call('POST', `/inventory/${salt._id}/adjust`, { delta: 4 }, admin);
  ok('F-07: positive adjustment still works', r.status === 200 && r.body.quantity === 4);

  // ================= F-11: URL scheme validation =================
  origLog('# F-11 URL validation');
  const bads = [
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)', '\u0001javascript:alert(1)',
    'vbscript:msgbox(1)', 'data:text/html,<script>alert(1)</script>', 'data:image/svg+xml;base64,PHN2Zz4=', 'file:///etc/passwd', 'blob:https://x/1',
    'ftp://example.com/a.png', '//evil.example/x.png', 'https://user:pass@example.com/a.png', 'https://', 'http:/', '/../etc/passwd', '/a/../../b', '\\\\evil\\x',
    'https://example.com/' + 'a'.repeat(3000), 123, {}, ['https://a.com'],
  ];
  ok('F-11: unit - every malicious/invalid asset URL rejected', bads.every((u) => !isSafeUrl(u, 'asset')));
  ok('F-11: unit - malicious map link schemes rejected & root paths not allowed for links', bads.every((u) => !isSafeUrl(u, 'link')) && !isSafeUrl('/uploads/x.png', 'link'));
  const goods = ['', undefined, null, 'https://example.com/a.png', 'http://example.com/a.png', 'https://cdn.example.com/a b.png'.replace(' ', '%20'), '/uploads/categories/cat-1.webp', '/Menu%20Categories/Image%20(1).png'];
  ok('F-11: unit - legitimate asset URLs accepted', goods.every((u) => isSafeUrl(u, 'asset')));
  ok('F-11: unit - legitimate map links accepted', ['https://maps.google.com/?q=Bazm', 'https://www.google.com/maps/place/x', 'http://maps.example.com/x', ''].every((u) => isSafeUrl(u, 'link')));

  r = await call('PUT', '/settings', { logo: 'javascript:alert(1)' }, admin);
  ok('F-11: settings logo javascript: rejected (400)', r.status === 400);
  r = await call('PUT', '/settings', { mapUrl: 'data:text/html,<script>alert(1)</script>' }, admin);
  ok('F-11: settings mapUrl data: rejected (400)', r.status === 400);
  r = await call('PUT', '/settings', { mapUrl: 'vbscript:x' }, admin);
  ok('F-11: settings mapUrl vbscript: rejected (400)', r.status === 400);
  r = await call('PUT', '/settings', { logo: '//evil.example/l.png' }, admin);
  ok('F-11: settings logo protocol-relative rejected (400)', r.status === 400);
  r = await call('PUT', '/settings', { logo: 'https://cdn.example.com/logo.png', mapUrl: 'https://maps.google.com/?q=Bazm' }, admin);
  ok('F-11: settings accepts https logo + map URL', r.status === 200 && r.body.logo === 'https://cdn.example.com/logo.png');
  r = await call('PUT', '/settings', { logo: '/uploads/categories/logo.webp' }, admin);
  ok('F-11: settings accepts same-site /uploads path', r.status === 200);
  r = await call('POST', '/menu', { name: 'XssDish', price: 1, category: String(cat._id), image: 'javascript:alert(document.cookie)' }, admin);
  ok('F-11: menu item image javascript: rejected (400)', r.status === 400);
  r = await call('POST', '/menu', { name: 'XssDish2', price: 1, category: String(cat._id), image: 'https://img.example.com/a.jpg' }, admin);
  ok('F-11: menu item https image accepted', r.status === 201);
  const dishId = r.body._id;
  r = await call('PUT', `/menu/${dishId}`, { image: 'data:image/svg+xml,<svg onload=alert(1)>' }, admin);
  ok('F-11: menu update image data: rejected (400) (update path validated)', r.status === 400);
  r = await call('POST', '/categories', { name: 'XssCat', image: 'data:text/html;base64,PHNjcmlwdD4=' }, admin);
  ok('F-11: category image data: rejected (400)', r.status === 400);
  r = await call('POST', '/inventory', { name: 'XssIng', image: 'JaVaScRiPt:alert(1)' }, admin);
  ok('F-11: inventory image javascript: rejected (400)', r.status === 400);
  r = await call('PUT', `/inventory/${salt._id}`, { image: 'vbscript:x' }, admin);
  ok('F-11: inventory update image vbscript: rejected (400)', r.status === 400);

  // ================= F-10: n8n webhook authentication =================
  origLog('# F-10 n8n webhook authentication');
  const SECRET = crypto.randomBytes(32).toString('hex');
  const sample = { reference: 'RMS-1', source: 'pos', orderType: 'takeaway', total: 500, customer: { name: 'Ali', phone: '+923001234567', address: 'secret street' }, items: [{ name: 'Karahi', quantity: 2 }], createdAt: new Date() };
  const built = buildRequest(sample, 'order.created', SECRET, 1700000000000);
  // Independent receiver-side verification (mirrors the n8n "Verify signature" node).
  const verify = (headers, raw, secret, nowSec) => {
    const ts = headers['x-bazm-timestamp'];
    if (!/^\d{10}$/.test(ts || '') || Math.abs(nowSec - Number(ts)) > 300) return false;
    const exp = 'sha256=' + crypto.createHmac('sha256', secret).update(ts + '.' + raw).digest('hex');
    const a = Buffer.from(headers['x-bazm-signature'] || '');
    const b = Buffer.from(exp);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const lower = (h) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
  ok('F-10: signed request verifies with the shared secret', verify(lower(built.headers), built.body, SECRET, 1700000000));
  ok('F-10: wrong secret rejected', !verify(lower(built.headers), built.body, 'x'.repeat(64), 1700000000));
  ok('F-10: tampered body rejected', !verify(lower(built.headers), built.body.replace('500', '5'), SECRET, 1700000000));
  ok('F-10: stale/replayed timestamp rejected', !verify(lower(built.headers), built.body, SECRET, 1700000000 + 3600));
  ok('F-10: missing signature rejected', !verify({ 'x-bazm-timestamp': '1700000000' }, built.body, SECRET, 1700000000));
  ok('F-10: payload excludes phone, address and payment data', !/923001234567|secret street|payment/.test(built.body));
  ok('F-10: sign() is deterministic HMAC-SHA256', sign(SECRET, '1', 'x') === crypto.createHmac('sha256', SECRET).update('1.x').digest('hex'));

  // End-to-end through notifyOrder against a local receiver.
  let hit = null;
  const recv = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => { hit = { headers: req.headers, raw: b }; res.end('ok'); });
  });
  await new Promise((res) => recv.listen(0, res));
  process.env.N8N_WEBHOOK_URL = `http://127.0.0.1:${recv.address().port}/hook`;
  delete process.env.N8N_WEBHOOK_SECRET;
  notifyOrder(sample);
  await new Promise((res) => setTimeout(res, 200));
  ok('F-10: no request is sent when the secret is not configured', hit === null && warnings.some((w) => /N8N_WEBHOOK_SECRET/.test(w)));
  process.env.N8N_WEBHOOK_SECRET = 'short';
  notifyOrder(sample);
  await new Promise((res) => setTimeout(res, 200));
  ok('F-10: weak (<32 char) secret refused', hit === null);
  process.env.N8N_WEBHOOK_SECRET = SECRET;
  notifyOrder(sample);
  await new Promise((res) => setTimeout(res, 300));
  ok('F-10: configured secret -> signed request received and verifiable', hit && verify(hit.headers, hit.raw, SECRET, Math.floor(Date.now() / 1000)) && hit.headers['x-bazm-event'] === 'order.created');
  hit = null;
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  notifyOrder(sample);
  await new Promise((res) => setTimeout(res, 200));
  process.env.NODE_ENV = prevEnv;
  ok('F-10: plain-http webhook URL refused in production', hit === null);
  warnings.length = 0;
  process.env.N8N_WEBHOOK_URL = 'http://127.0.0.1:1/unreachable';
  let threwHook = false;
  try { notifyOrder(sample); } catch { threwHook = true; }
  await new Promise((res) => setTimeout(res, 400));
  ok('F-10: unreachable webhook never throws into order flow', !threwHook);
  ok('F-10: failure logs contain no secret, URL or customer data', warnings.length > 0 && warnings.every((w) => !w.includes(SECRET) && !w.includes('127.0.0.1') && !w.includes('Ali')));
  delete process.env.N8N_WEBHOOK_URL;
  delete process.env.N8N_WEBHOOK_SECRET;
  recv.close();

  // ================= F-12: deployment hardening =================
  origLog('# F-12 deployment hardening');
  const good = { NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), MONGODB_URI: 'mongodb+srv://user:pw@cluster0.example.mongodb.net/bazm', CLIENT_URL: 'https://bazm.example.com', TRUST_PROXY: '1' };
  ok('F-12: valid production config passes', validateEnv(good).length === 0);
  ok('F-12: production rejects localhost MongoDB', validateEnv({ ...good, MONGODB_URI: 'mongodb://user:pw@localhost:27017/x?tls=true' }).some((e) => /localhost/.test(e)));
  ok('F-12: production rejects 127.0.0.1 MongoDB', validateEnv({ ...good, MONGODB_URI: 'mongodb://127.0.0.1:27017/x' }).some((e) => /localhost/.test(e)));
  ok('F-12: production rejects unauthenticated MongoDB URI', validateEnv({ ...good, MONGODB_URI: 'mongodb+srv://cluster0.example.mongodb.net/bazm' }).some((e) => /credentials/.test(e)));
  ok('F-12: production requires TLS for mongodb:// URIs', validateEnv({ ...good, MONGODB_URI: 'mongodb://u:p@db.example.com:27017/x' }).some((e) => /TLS/.test(e)));
  ok('F-12: production requires MONGODB_URI', validateEnv({ ...good, MONGODB_URI: '' }).length > 0);
  ok('F-12: production requires CLIENT_URL', validateEnv({ ...good, CLIENT_URL: '' }).some((e) => /CLIENT_URL/.test(e)));
  ok('F-12: production rejects http:// and wildcard CORS origins', validateEnv({ ...good, CLIENT_URL: 'http://bazm.example.com' }).length > 0 && validateEnv({ ...good, CLIENT_URL: '*' }).length > 0);
  ok('F-12: production requires TRUST_PROXY', validateEnv({ ...good, TRUST_PROXY: '' }).some((e) => /TRUST_PROXY/.test(e)));
  ok('F-12: production requires n8n secret when webhook URL set', validateEnv({ ...good, N8N_WEBHOOK_URL: 'https://n8n.example.com/webhook/x' }).some((e) => /N8N_WEBHOOK_SECRET/.test(e)));
  ok('F-12: weak/missing JWT_SECRET rejected', validateEnv({ ...good, JWT_SECRET: 'short' }).length > 0);
  ok('F-12: development config stays permissive for localhost', validateEnv({ JWT_SECRET: 'x'.repeat(40), MONGODB_URI: 'mongodb://localhost:27017/x' }).length === 0);

  // HTTPS enforcement + HSTS in a production-configured child process (no DB needed for these routes).
  const child = `
    const app = require('./app');
    const s = app.listen(0, async () => {
      const u = 'http://127.0.0.1:' + s.address().port;
      const out = {};
      let r = await fetch(u + '/api/nothing'); out.plain = r.status;
      r = await fetch(u + '/api/nothing', { headers: { 'X-Forwarded-Proto': 'https' } }); out.forwardedStatusNot426 = r.status === 404;
      r = await fetch(u + '/api/health', { headers: { 'X-Forwarded-Proto': 'https' } }); out.hsts = r.headers.get('strict-transport-security');
      r = await fetch(u + '/api/health'); out.healthPlain = r.status;
      r = await fetch(u + '/api/health', { headers: { 'X-Forwarded-Proto': 'https', Origin: 'https://bazm.example.com' } }); out.corsOk = r.headers.get('access-control-allow-origin');
      r = await fetch(u + '/api/health', { headers: { 'X-Forwarded-Proto': 'https', Origin: 'https://evil.example' } }); out.corsEvil = r.headers.get('access-control-allow-origin');
      r = await fetch(u + '/api/health', { method: 'POST', headers: { 'X-Forwarded-Proto': 'https', 'Content-Type': 'application/json' }, body: '{bad json' }); out.badJson = r.status; out.badJsonBody = await r.text();
      console.log(JSON.stringify(out)); s.closeAllConnections(); s.close();
    });`;
  const prodOut = JSON.parse(
    execFileSync(process.execPath, ['-e', child], {
      cwd: require('path').join(__dirname, '..'),
      env: { ...process.env, NODE_ENV: 'production', TRUST_PROXY: '1', CLIENT_URL: 'https://bazm.example.com' },
    }).toString().trim().split('\n').pop()
  );
  ok('F-12: production rejects plain-HTTP API requests (426)', prodOut.plain === 426);
  ok('F-12: production accepts proxy-terminated HTTPS (X-Forwarded-Proto)', prodOut.forwardedStatusNot426 === true);
  ok('F-12: HSTS sent in production over HTTPS', /max-age=\d{7,}/.test(prodOut.hsts || '') && /includeSubDomains/.test(prodOut.hsts));
  ok('F-12: health probe works over plain HTTP in production', prodOut.healthPlain === 200);
  ok('F-12: production CORS allows only the configured origin', prodOut.corsOk === 'https://bazm.example.com' && prodOut.corsEvil === null);
  ok('F-12: malformed JSON yields generic 400 without parser internals/stack', prodOut.badJson === 400 && /Invalid JSON/.test(prodOut.badJsonBody) && !/at |JSON\.parse|Unexpected|node_modules/.test(prodOut.badJsonBody));

  // Dev-mode app: headers, CORS, error handling.
  r = await call('GET', '/health', null, null, { Origin: 'http://evil.example' });
  ok('F-12: untrusted Origin gets no CORS allow header', r.headers.get('access-control-allow-origin') === null);
  r = await call('GET', '/health', null, null, { Origin: 'http://localhost:3000' });
  ok('F-12: trusted Origin allowed with credentials', r.headers.get('access-control-allow-origin') === 'http://localhost:3000' && r.headers.get('access-control-allow-credentials') === 'true');
  ok('F-12: no x-powered-by, CSP default-src none, nosniff, no-store', !r.headers.get('x-powered-by') && /default-src 'none'/.test(r.headers.get('content-security-policy') || '') && r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('cache-control') === 'no-store');
  ok('F-12: no HSTS over plain dev HTTP (only when HTTPS is guaranteed)', r.headers.get('strict-transport-security') === null);
  const raw = await fetch(base + '/orders/pos', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + admin }, body: '{"a":' });
  const rawText = await raw.text();
  ok('F-12: dev malformed JSON -> 400 generic', raw.status === 400 && !/at |node_modules/.test(rawText));

  // Audit logging
  origLog('# F-12 audit logging');
  authRoutes._clearFailedAttempts();
  auditLines.length = 0;
  await call('POST', '/auth/login', { email: 'nobody@example.com', password: 'wrong-password-1' });
  ok('F-12: failed login audited without email or password', auditLines.some((l) => l.event === 'auth.login.failed' && l.account && !JSON.stringify(l).includes('nobody@example.com') && !JSON.stringify(l).includes('wrong-password-1')));
  r = await call('POST', '/auth/login', { email: 'admin@restaurant.local', password: 'ChangeMe123!' });
  ok('F-12: successful login audited', auditLines.some((l) => l.event === 'auth.login.success' && l.role === 'admin'));
  r = await call('POST', '/auth/register', { name: 'Aud', email: 'aud@x.com', password: 'password123', role: 'cashier' }, admin);
  const audUser = r.body._id;
  ok('F-12: staff creation audited', auditLines.some((l) => l.event === 'admin.staff.created' && l.targetId === audUser && l.actor && l.actor.role === 'admin'));
  r = await call('PUT', `/users/${audUser}`, { role: 'waiter', password: 'newPassword123' }, admin);
  ok('F-12: password change audited', auditLines.some((l) => l.event === 'admin.user.password_changed' && l.targetId === audUser));
  ok('F-12: role change audited with from/to', auditLines.some((l) => l.event === 'admin.user.role_changed' && l.from === 'cashier' && l.to === 'waiter'));
  r = await call('PUT', `/employees/${audUser}`, { isActive: false }, admin);
  ok('F-12: account deactivation audited', auditLines.some((l) => l.event === 'admin.user.deactivated' && l.targetId === audUser));
  r = await call('PUT', '/settings', { tagline: 'Audited' }, admin);
  ok('F-12: settings change audited', auditLines.some((l) => l.event === 'admin.settings.updated'));
  r = await call('DELETE', `/users/${audUser}`, null, admin);
  ok('F-12: account deletion audited', auditLines.some((l) => l.event === 'admin.user.deleted' && l.targetId === audUser));
  const allAudit = JSON.stringify(auditLines);
  ok('F-12: audit log never contains passwords, JWTs or cookies', !/newPassword123|ChangeMe123|password123|eyJ[A-Za-z0-9_-]{10,}|bazm_token/.test(allAudit));
  let loop = 0;
  for (let i = 0; i < 6; i++) await call('POST', '/auth/login', { email: 'victim@example.com', password: 'bad-password-' + i });
  loop = auditLines.filter((l) => l.event === 'auth.login.blocked_cooldown').length;
  ok('F-12: per-account cooldown blocks are audited', loop >= 1);
  authRoutes._clearFailedAttempts();

  // ================= F-08: rate limiting =================
  origLog('# F-08 rate limiting');
  const has429 = (list) => list.some((x) => x.status === 429);
  const seq = async (fn, times) => { const out = []; for (let i = 0; i < times; i++) out.push(await fn()); return out; };

  let res = await seq(() => call('GET', '/orders/track/RMS-DOES-NOT-EXIST'), 8);
  ok('F-08: public order tracking limited (404s then 429)', res.slice(0, 5).every((x) => x.status === 404) && has429(res));
  ok('F-08: 429 body is consistent JSON { message }', typeof res[7].body.message === 'string' && res[7].status === 429);
  ok('F-08: 429 sends standard RateLimit headers', res[7].headers.get('ratelimit-limit') !== null || res[7].headers.get('ratelimit') !== null);

  res = await seq(() => call('POST', '/ai/ask', { question: 'best sellers?' }, admin), 6);
  ok('F-08: AI endpoint limited (3/min) and consistent 429', res.slice(0, 3).every((x) => x.status === 200) && res.slice(3).every((x) => x.status === 429));

  const tiny = 'data:image/png;base64,' + Buffer.from('not a real image').toString('base64');
  res = await seq(() => call('POST', '/categories/upload', { dataUrl: tiny }, admin), 6);
  ok('F-08: upload endpoint limited (3 then 429; limiter precedes body parsing)', res.slice(0, 3).every((x) => x.status === 400) && res.slice(3).every((x) => x.status === 429));
  const anon = await call('POST', '/categories/upload', { dataUrl: tiny });
  ok('F-08: anonymous upload floods are throttled too (429 shared per-IP limiter)', anon.status === 429);

  res = await seq(() => call('GET', '/settings'), 14);
  ok('F-08: public catalogue reads limited (10/min)', res.slice(0, 10).every((x) => x.status === 200) && has429(res));

  // Staff workflows are NOT throttled by these limits: many authenticated POS/kitchen/inventory operations succeed.
  res = await seq(() => call('GET', '/inventory', null, admin), 40);
  ok('F-08: normal staff workflow (40 inventory reads) not throttled', res.every((x) => x.status === 200));
  res = await seq(() => call('GET', '/kitchen/orders', null, admin), 40);
  ok('F-08: normal kitchen polling (40 reads) not throttled', res.every((x) => x.status === 200));

  r = await call('POST', '/auth/login', { email: 'admin@restaurant.local', password: 'ChangeMe123!' });
  ok('F-08: login limiter does not block successful logins', r.status === 200);

  res = await seq(() => call('GET', '/nope-global-limit'), 420);
  ok('F-08: global API limiter engages for floods (429)', has429(res));

  server.close();
  console.log = origLog;
  console.warn = origWarn;
  origLog(`\nAll ${n} Phase 2 checks passed`);
  await mongoose.disconnect();
  process.exit(0);
})().catch((e) => {
  console.log = origLog;
  console.error('FAIL:', e.message);
  console.error(e.stack && e.stack.split('\n').slice(0, 4).join('\n'));
  process.exit(1);
});
