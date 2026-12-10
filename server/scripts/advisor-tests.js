// End-to-end tests for the Admin-only Business Advisor, ingredient costing, persisted chats,
// automatic briefing, and reversible Approve & Execute + Undo actions.
// Run: node scripts/advisor-tests.js
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters-for-hs256';
process.env.CLIENT_URL = 'http://localhost:3000';
process.env.GEMINI_API_KEY = '';
process.env.AUDIT_LOG = 'off';
process.env.RATE_LIMIT_AI_PER_MIN = '50';

const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

(async () => {
  const mem = await MongoMemoryServer.create({ instance: { launchTimeout: 30000 } });
  await mongoose.connect(mem.getUri());

  const User = require('../models/User');
  const Category = require('../models/Category');
  const MenuItem = require('../models/MenuItem');
  const Ingredient = require('../models/Ingredient');
  const AdvisorAction = require('../models/AdvisorAction');
  const advisorActions = require('../services/advisorActions');
  const reports = require('../services/reports');

  const adminUser = await User.create({
    name: 'Test Admin',
    email: 'admin@test.local',
    password: 'ChangeMe123!',
    role: 'admin',
  });
  await User.create({
    name: 'Test Manager',
    email: 'manager@test.local',
    password: 'ChangeMe123!',
    role: 'manager',
  });
  await User.create({
    name: 'Test Customer',
    email: 'cust@test.local',
    password: 'ChangeMe123!',
    role: 'customer',
  });

  const server = require('../app').listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const call = async (method, path, body, token) => {
    const r = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json() };
  };

  let n = 0;
  const ok = (name, cond) => {
    assert(cond, `FAILED: ${name}`);
    console.log('PASS', ++n, name);
  };

  try {
    const admin = (await call('POST', '/auth/login', { email: 'admin@test.local', password: 'ChangeMe123!' })).body.token;
    const manager = (await call('POST', '/auth/login', { email: 'manager@test.local', password: 'ChangeMe123!' })).body.token;
    const customer = (await call('POST', '/auth/login', { email: 'cust@test.local', password: 'ChangeMe123!' })).body.token;

    // 1. Admin-only RBAC
    ok('manager blocked from /ai/ask (403)', (await call('POST', '/ai/ask', { question: 'sales?' }, manager)).status === 403);
    ok('manager blocked from /ai/briefing (403)', (await call('GET', '/ai/briefing', null, manager)).status === 403);
    ok('manager blocked from /ai/conversations (403)', (await call('GET', '/ai/conversations', null, manager)).status === 403);
    ok('customer blocked from /ai/ask (403)', (await call('POST', '/ai/ask', { question: 'sales?' }, customer)).status === 403);

    // 2. Ingredient costPerUnit + MenuItem margin computation
    const cat = await Category.create({ name: 'Mains' });
    const ingRes = await call(
      'POST',
      '/inventory',
      { name: 'Chicken', unit: 'kg', quantity: 2, reorderThreshold: 5, costPerUnit: 600 },
      admin
    );
    ok('create ingredient with optional costPerUnit', ingRes.status === 201 && ingRes.body.costPerUnit === 600);

    const ingNoCost = await call(
      'POST',
      '/inventory',
      { name: 'Spices', unit: 'kg', quantity: 10, reorderThreshold: 2 },
      admin
    );
    ok('create ingredient without costPerUnit defaults to null', ingNoCost.status === 201 && ingNoCost.body.costPerUnit === null);

    const dish = await MenuItem.create({
      name: 'Chicken Karahi',
      category: cat._id,
      price: 1200,
      isAvailable: true,
      ingredients: [{ ingredient: ingRes.body._id, quantity: 0.5 }],
    });

    const margins = await reports.menuMargins(reports.resolveRange());
    const karahiMargin = margins.find((m) => m.name === 'Chicken Karahi');
    ok(
      'menuMargins computes exact cost (Rs. 300) and margin (75%)',
      karahiMargin && karahiMargin.estimatedCost === 300 && karahiMargin.marginPercent === 75 && karahiMargin.costCoverage === 'full'
    );

    // 3. Auto briefing + caching
    const brief1 = await call('GET', '/ai/briefing', null, admin);
    ok('GET /ai/briefing succeeds for admin', brief1.status === 200 && brief1.body.reply && Array.isArray(brief1.body.highlights));
    const brief2 = await call('GET', '/ai/briefing', null, admin);
    ok('GET /ai/briefing returns cached response', brief2.status === 200 && brief2.body.cached === true);

    // 4. Persisted admin conversations
    const ask1 = await call('POST', '/ai/ask', { question: 'Show dish margins', timeframe: '7d' }, admin);
    ok('POST /ai/ask creates conversation and answers margins', ask1.status === 200 && ask1.body.conversationId && ask1.body.text.includes('75%'));

    const ask2 = await call(
      'POST',
      '/ai/ask',
      { question: 'Which ingredients are low stock?', conversationId: ask1.body.conversationId, timeframe: '7d' },
      admin
    );
    ok('POST /ai/ask appends to existing conversation and creates restock action', ask2.status === 200 && ask2.body.actions.length === 1);

    const list = await call('GET', '/ai/conversations', null, admin);
    ok('GET /ai/conversations lists saved thread with 4 messages', list.status === 200 && list.body.length === 1 && list.body[0].messageCount === 4);

    // 5. Execute + Undo for all 4 reversible action types
    const created = await advisorActions.validateAndCreateActions(
      [
        { type: 'toggle_menu_availability', targetName: 'Chicken Karahi', payload: { isAvailable: false }, reason: 'Test pause' },
        { type: 'update_menu_price', targetName: 'Chicken Karahi', payload: { price: 1350 }, reason: 'Test repricing' },
        { type: 'restock_ingredient', targetName: 'Chicken', payload: { addQuantity: 8 }, reason: 'Test restock' },
        { type: 'update_reorder_threshold', targetName: 'Chicken', payload: { reorderThreshold: 4 }, reason: 'Test threshold' },
      ],
      { conversationId: ask1.body.conversationId, adminId: adminUser._id }
    );
    ok('validateAndCreateActions created all 4 reversible actions', created.length === 4);

    // 5a. toggle_menu_availability
    let ex = await call('POST', `/ai/actions/${created[0]._id}/execute`, null, admin);
    ok('execute toggle_menu_availability sets isAvailable=false', ex.status === 200 && (await MenuItem.findById(dish._id)).isAvailable === false);
    ok('double execute rejected (409)', (await call('POST', `/ai/actions/${created[0]._id}/execute`, null, admin)).status === 409);
    let un = await call('POST', `/ai/actions/${created[0]._id}/undo`, null, admin);
    ok('undo toggle_menu_availability restores isAvailable=true', un.status === 200 && (await MenuItem.findById(dish._id)).isAvailable === true);
    ok('double undo rejected (409)', (await call('POST', `/ai/actions/${created[0]._id}/undo`, null, admin)).status === 409);

    // 5b. update_menu_price
    ex = await call('POST', `/ai/actions/${created[1]._id}/execute`, null, admin);
    ok('execute update_menu_price sets price=1350', ex.status === 200 && (await MenuItem.findById(dish._id)).price === 1350);
    un = await call('POST', `/ai/actions/${created[1]._id}/undo`, null, admin);
    ok('undo update_menu_price restores price=1200', un.status === 200 && (await MenuItem.findById(dish._id)).price === 1200);

    // 5c. restock_ingredient
    ex = await call('POST', `/ai/actions/${created[2]._id}/execute`, null, admin);
    ok('execute restock_ingredient increases quantity 2 -> 10', ex.status === 200 && (await Ingredient.findById(ingRes.body._id)).quantity === 10);
    un = await call('POST', `/ai/actions/${created[2]._id}/undo`, null, admin);
    ok('undo restock_ingredient restores quantity -> 2', un.status === 200 && (await Ingredient.findById(ingRes.body._id)).quantity === 2);

    // 5d. update_reorder_threshold
    ex = await call('POST', `/ai/actions/${created[3]._id}/execute`, null, admin);
    ok('execute update_reorder_threshold sets threshold=4', ex.status === 200 && (await Ingredient.findById(ingRes.body._id)).reorderThreshold === 4);
    un = await call('POST', `/ai/actions/${created[3]._id}/undo`, null, admin);
    ok('undo update_reorder_threshold restores threshold=5', un.status === 200 && (await Ingredient.findById(ingRes.body._id)).reorderThreshold === 5);

    // 6. Recent actions log + delete conversation
    const log = await call('GET', '/ai/actions', null, admin);
    ok('GET /ai/actions returns executed/undone log', log.status === 200 && log.body.length === 4);

    const del = await call('DELETE', `/ai/conversations/${ask1.body.conversationId}`, null, admin);
    ok('DELETE /ai/conversations/:id deletes thread', del.status === 200);
    const remainingExecuted = await AdvisorAction.countDocuments({ status: 'undone' });
    ok('deleting conversation preserves executed/undone audit history', remainingExecuted === 4);

    console.log(`\nALL ${n} ADVISOR TESTS PASSED`);
  } finally {
    server.close();
    await mongoose.disconnect();
    await mem.stop();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
