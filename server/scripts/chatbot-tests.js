// End-to-end tests for the customer chatbot, calories per portion, and data-safety guarantees.
// Run: node scripts/chatbot-tests.js
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters-for-hs256';
process.env.RATE_LIMIT_CHAT_PER_MIN = '25';
process.env.CLIENT_URL = 'http://localhost:3000';
// Keep empty so dotenv inside seed.js does not inject a real key during offline fallback tests.
process.env.GEMINI_API_KEY = '';

const assert = require('assert');
const mongoose = require('mongoose');
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/rms-chatbot-test';

(async () => {
  await mongoose.connect(URI);
  await mongoose.connection.dropDatabase();
  const seed = require('./seed');
  seed.sample = true;
  await seed();

  const server = require('../app').listen(0);
  const base = `http://localhost:${server.address().port}/api`;
  const realFetch = global.fetch;

  const call = async (method, path, body, token) => {
    const r = await realFetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json() };
  };

  let n = 0;
  const ok = (name, cond) => {
    assert(cond, `FAILED: ${name}`);
    console.log('PASS', ++n, name);
  };

  // 1. Admin login + configure calories per portion & delivery areas
  let r = await call('POST', '/auth/login', { email: 'admin@restaurant.local', password: 'ChangeMe123!' });
  ok('admin login', r.status === 200 && r.body.token);
  const admin = r.body.token;

  r = await call('PUT', '/settings', {
    phone: '+92-300-1112222',
    address: 'MM Alam Road, Lahore',
    openingHours: 'Mon-Sun 12:00 - 00:00',
    deliveryFee: 200,
    deliveryAreas: 'DHA, Gulberg, Model Town',
    tax: { cash: 16, card: 5 },
  }, admin);
  ok('admin saves deliveryAreas in settings', r.status === 200 && r.body.deliveryAreas === 'DHA, Gulberg, Model Town');

  const menuList = (await call('GET', '/menu?all=true', undefined, admin)).body;
  const burger = menuList.find((i) => i.name === 'Beef Burger');
  const karahi = menuList.find((i) => i.name === 'Chicken Karahi');

  r = await call('PUT', `/menu/${burger._id}`, {
    name: burger.name,
    description: 'Juicy charcoal-grilled beef patty',
    price: 750,
    calories: 620,
    category: burger.category._id,
    portions: [
      { label: 'Single', price: 750, calories: 620 },
      { label: 'Double', price: 1150, calories: 980 },
    ],
  }, admin);
  ok('admin saves calories per portion on Beef Burger', r.status === 200 && r.body.portions.length === 2 && r.body.portions[1].calories === 980);

  r = await call('PUT', `/menu/${karahi._id}`, {
    name: karahi.name,
    description: 'Spicy tomato karahi',
    price: 1400,
    calories: 850,
    category: karahi.category._id,
  }, admin);
  ok('admin saves base calories on Chicken Karahi', r.status === 200 && r.body.calories === 850);

  // Add a secret ingredient & unavailable item to verify they never leak to the chatbot
  const ingRes = await call('POST', '/inventory', { name: 'Secret Spice Mix', unit: 'kg', quantity: 42, reorderThreshold: 5 }, admin);
  ok('secret ingredient created', ingRes.status === 201);
  await call('PUT', `/menu/${karahi._id}`, {
    name: karahi.name,
    description: 'Spicy tomato karahi',
    price: 1400,
    calories: 850,
    category: karahi.category._id,
    ingredients: [{ ingredient: ingRes.body._id, quantity: 0.5 }],
  }, admin);
  const hiddenItem = await call('POST', '/menu', {
    name: 'VIP Secret Dish',
    price: 9999,
    category: burger.category._id,
    isAvailable: false,
  }, admin);
  ok('unavailable item created', hiddenItem.status === 201);

  // Create a customer & website order with personal info (phone, address, notes)
  r = await call('POST', '/auth/signup', {
    name: 'Zainab Private',
    email: 'zainab@private.local',
    password: 'password123',
    phone: '+923009998877',
  });
  const custToken = r.body.token;
  const orderRes = await call('POST', '/orders', {
    orderType: 'delivery',
    customer: { name: 'Zainab Private', phone: '+923009998877', address: 'House 99 Secret Lane DHA' },
    notes: 'Ring bell twice secret code 4444',
    items: [{ menuItem: burger._id, portion: 'Double', quantity: 1 }],
  }, custToken);
  ok('customer order placed', orderRes.status === 201 && orderRes.body.reference);
  const orderRef = orderRes.body.reference;

  // 2. Input validation
  r = await call('POST', '/chat', { message: '   ' });
  ok('empty message rejected (400)', r.status === 400);
  r = await call('POST', '/chat', { message: 'a'.repeat(501) });
  ok('too-long message rejected (400)', r.status === 400);
  r = await call('POST', '/chat', { message: 'hi', history: [{ role: 'user', $gt: '' }] });
  ok('NoSQL operator in chat body rejected (400)', r.status === 400);

  // 3. Fallback mode tests (no GEMINI_API_KEY)
  r = await call('POST', '/chat', { message: 'How many calories in Beef Burger?' });
  ok('calories per portion returned from DB', r.status === 200 && r.body.mode === 'basic' && r.body.reply.includes('Single: 620 kcal') && r.body.reply.includes('Double: 980 kcal'));
  ok('hydrated item card included with portion calories', r.body.items.length === 1 && r.body.items[0].name === 'Beef Burger' && r.body.items[0].portions[1].calories === 980);
  ok('item card does not expose ingredients', r.body.items[0].ingredients === undefined);

  r = await call('POST', '/chat', {
    message: 'How many calories in my cart?',
    cart: [
      { menuItem: burger._id, portion: 'Double', quantity: 1 },
      { menuItem: karahi._id, quantity: 1 },
    ],
  });
  ok('cart calories calculated accurately (980 + 850 = 1830)', r.status === 200 && r.body.reply.includes('1830 kcal'));

  r = await call('POST', '/chat', { message: `Check my order ${orderRef}` });
  const orderStr = JSON.stringify(r.body);
  ok('order tracking returns status & order card', r.status === 200 && r.body.order && r.body.order.reference === orderRef && r.body.order.status === 'pending');
  ok('order tracking never leaks customer PII or notes', !orderStr.includes('Zainab') && !orderStr.includes('9998877') && !orderStr.includes('Secret Lane') && !orderStr.includes('4444'));

  r = await call('POST', '/chat', { message: 'Track RMS-20260101-AAAAAA' });
  ok('unknown order ref handled cleanly', r.status === 200 && r.body.order === null && /couldn't find/i.test(r.body.reply));

  r = await call('POST', '/chat', { message: 'Which areas do you deliver to?' });
  ok('delivery areas FAQ answered from Settings', r.status === 200 && r.body.reply.includes('DHA, Gulberg, Model Town') && r.body.reply.includes('Rs. 200'));

  r = await call('POST', '/chat', { message: 'What are your timings?' });
  ok('timings FAQ answered from Settings', r.status === 200 && r.body.reply.includes('12:00 - 00:00'));

  r = await call('POST', '/chat', { message: 'What payment methods do you accept?' });
  ok('payment FAQ answered from Settings', r.status === 200 && r.body.reply.includes('Cash') && r.body.reply.includes('16%'));

  // 4. Mocked Gemini mode: inspect exact outbound payload & response hydration
  let capturedGeminiReq = null;
  process.env.GEMINI_API_KEY = 'fake-test-key';
  global.fetch = async (url, opts) => {
    if (String(url).startsWith('https://generativelanguage.googleapis.com')) {
      capturedGeminiReq = { url, headers: opts.headers, body: JSON.parse(opts.body) };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          output_text: JSON.stringify({
            reply: 'Beef Burger Single mein 620 kcal aur Double mein 980 kcal hain! Aap neeche se add kar sakte hain.',
            item_refs: ['i1', 'i999'],
            show_checkout: true,
          }),
        }),
      };
    }
    return realFetch(url, opts);
  };

  r = await call('POST', '/chat', {
    message: 'beef burger mein kitni calories hain?',
    history: [{ role: 'user', text: 'Salam' }, { role: 'bot', text: 'Walaikum Assalam!' }],
  });
  ok('Gemini mode succeeds with Roman Urdu reply', r.status === 200 && r.body.mode === 'ai' && r.body.reply.includes('620 kcal'));
  ok('Gemini item_refs hydrated from DB and bogus refs dropped', r.body.items.length === 1 && r.body.items[0].name === 'Beef Burger');
  ok('showCheckout flag passed through', r.body.showCheckout === true);
  ok('Gemini request is stateless (store=false) with API key header', capturedGeminiReq.body.store === false && capturedGeminiReq.headers['x-goog-api-key'] === 'fake-test-key');

  const promptBlob = JSON.stringify(capturedGeminiReq.body);
  ok('Gemini prompt excludes secret ingredients, unavailable items, Mongo IDs, and customer PII',
    !promptBlob.includes('Secret Spice Mix') &&
    !promptBlob.includes('VIP Secret Dish') &&
    !promptBlob.includes(burger._id) &&
    !promptBlob.includes('Zainab') &&
    !promptBlob.includes('9998877')
  );

  // 5. Gemini failure gracefully falls back to basic mode
  global.fetch = async (url, opts) => {
    if (String(url).startsWith('https://generativelanguage.googleapis.com')) {
      return { ok: false, status: 503, json: async () => ({ error: { message: 'Service overloaded' } }) };
    }
    return realFetch(url, opts);
  };
  r = await call('POST', '/chat', { message: 'What are your timings?' });
  ok('Gemini 503 falls back cleanly to basic mode', r.status === 200 && r.body.mode === 'basic' && r.body.reply.includes('12:00 - 00:00'));

  global.fetch = realFetch;
  delete process.env.GEMINI_API_KEY;

  // 6. Rate limiter triggers 429 after exceeding RATE_LIMIT_CHAT_PER_MIN
  let hit429 = false;
  for (let i = 0; i < 30; i++) {
    const res = await call('POST', '/chat', { message: 'hi' });
    if (res.status === 429) {
      hit429 = true;
      break;
    }
  }
  ok('chat endpoint enforces rate limit (429)', hit429);

  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  console.log(`\nAll ${n} chatbot checks passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
