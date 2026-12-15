// Automated tests for WhatsApp ordering state machine (Pickup, Delivery + Address, Reconfirm YES, Cancel).
// Run: node scripts/whatsapp-tests.js
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters-for-hs256';
process.env.WHATSAPP_WEBHOOK_SECRET = 'test-wa-secret-123456';
delete process.env.CHATWOOT_API_TOKEN;
delete process.env.CHATWOOT_WHATSAPP_INBOX_ID;

const assert = require('assert');
const MenuItem = require('../models/MenuItem');
const Order = require('../models/Order');
const Customer = require('../models/Customer');
const Settings = require('../models/Settings');
const app = require('../app');

let n = 0;
const ok = (name, cond) => {
  assert(cond, `FAILED: ${name}`);
  console.log('PASS', ++n, name);
};

(async () => {
  // Mock DB models so tests run completely offline without touching production data.
  const sampleMenu = [
    {
      _id: '507f1f77bcf86cd799439101',
      name: 'Chicken Karahi',
      price: 1200,
      isAvailable: true,
      portions: [
        { label: 'Half (0.5kg)', price: 1200 },
        { label: 'Full (1kg)', price: 2200 },
      ],
    },
    {
      _id: '507f1f77bcf86cd799439102',
      name: 'Mint Lemonade',
      price: 250,
      isAvailable: true,
      portions: [],
    },
  ];

  MenuItem.find = () => ({
    populate: () => ({
      sort: async () => sampleMenu,
    }),
  });
  Settings.get = async () => ({ deliveryFee: 200, tax: { cash: 16, card: 5 } });
  Customer.updateOne = async () => ({ acknowledged: true });

  const createdOrders = [];
  Order.create = async (doc) => {
    const saved = { _id: `ord-${createdOrders.length + 1}`, ...doc };
    createdOrders.push(saved);
    return saved;
  };

  const srv = app.listen(0);
  const url = `http://127.0.0.1:${srv.address().port}/api/whatsapp/message`;
  const send = async (body, secret = process.env.WHATSAPP_WEBHOOK_SECRET) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(secret && { 'X-WhatsApp-Secret': secret }),
      },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };

  // 1. Auth check
  let r = await send({ from: '923001112222@c.us', text: 'hi' }, 'wrong');
  ok('rejects invalid X-WhatsApp-Secret with 401', r.status === 401);

  // 2. Ignores fromMe messages
  r = await send({ payload: { fromMe: true, from: '923001112222@c.us', body: 'echo' } });
  ok('ignores fromMe=true messages', r.status === 200 && r.body.ignored === true);

  // 3. Full Delivery flow: order -> delivery -> address -> YES
  const customer = '923001234567@c.us';
  r = await send({ from: customer, senderName: 'Ali', text: 'I want to order 2 Chicken Karahi Full and 1 Mint Lemonade' });
  ok('step 1 extracts items & asks Pickup or Delivery', r.status === 200 && r.body.state === 'awaiting_type' && /Pickup.*Delivery/i.test(r.body.reply) && /Full/.test(r.body.reply));

  r = await send({ from: customer, senderName: 'Ali', text: 'Delivery' });
  ok('step 2 asks for delivery address', r.status === 200 && r.body.state === 'awaiting_address' && /address/i.test(r.body.reply));

  r = await send({ from: customer, senderName: 'Ali', text: 'House 42, Street 5, DHA Phase 6, Lahore' });
  ok('step 3 shows full summary and asks YES to confirm', r.status === 200 && r.body.state === 'awaiting_confirm' && /YES/i.test(r.body.reply) && /DHA Phase 6/.test(r.body.reply));

  r = await send({ from: customer, senderName: 'Ali', text: 'YES' });
  ok('step 4 places WhatsApp order with RMS reference', r.status === 200 && r.body.state === 'idle' && /^RMS-\d{8}-[A-F0-9]{6}$/.test(r.body.orderReference));

  const placed = createdOrders[0];
  ok('created order has source=whatsapp, delivery address, 2 items, and correct total', placed && placed.source === 'whatsapp' && placed.orderType === 'delivery' && placed.customer.address.includes('DHA Phase 6') && placed.items.length === 2 && placed.subtotal === 4650 && placed.deliveryFee === 200 && placed.total === 4650 + 200 + Math.round(4650 * 0.16));

  // 4. Pickup flow skips address step
  const customer2 = '923009876543@c.us';
  r = await send({ from: customer2, senderName: 'Sara', text: 'Order 2 Mint Lemonade' });
  ok('pickup step 1 asks Pickup or Delivery', r.body.state === 'awaiting_type');
  r = await send({ from: customer2, senderName: 'Sara', text: 'Pickup' });
  ok('pickup step 2 skips address straight to confirmation', r.body.state === 'awaiting_confirm' && /Pickup/.test(r.body.reply));
  r = await send({ from: customer2, senderName: 'Sara', text: 'NO' });
  ok('replying NO cancels order cleanly', r.body.state === 'idle' && /cancelled/i.test(r.body.reply) && createdOrders.length === 1);

  srv.close();
  console.log(`\nALL ${n} WHATSAPP ORDER AUTOMATION TESTS PASSED`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
