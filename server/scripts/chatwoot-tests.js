// Standalone unit & HTTP tests for the Chatwoot Agent Bot webhook integration.
// Run: node scripts/chatwoot-tests.js
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters-for-hs256';
process.env.CLIENT_URL = 'http://localhost:3000';
process.env.CHATWOOT_BASE_URL = 'http://chatwoot.test:3001';
process.env.CHATWOOT_BOT_TOKEN = 'bot-secret-token-123';
process.env.CHATWOOT_WEBHOOK_SECRET = 'webhook-shared-secret-xyz-123456';

const assert = require('assert');
const chatbotModule = require('../services/chatbot');

// Stub chatbot.chat so tests run offline without MongoDB or live Gemini calls.
let lastChatArgs = null;
chatbotModule.chat = async (args) => {
  lastChatArgs = args;
  return {
    reply: 'Try our Chicken Karahi for a spicy classic!',
    items: [
      {
        name: 'Chicken Karahi',
        price: 1800,
        calories: null,
        portions: [
          { label: 'Half', price: 1100, calories: 650 },
          { label: 'Full', price: 1800, calories: 1250 },
        ],
      },
    ],
    order: null,
    showCheckout: false,
    mode: 'ai',
  };
};

const chatwoot = require('../services/chatwoot');
const app = require('../app');

let n = 0;
const ok = (name, cond) => {
  assert(cond, `FAILED: ${name}`);
  console.log('PASS', ++n, name);
};

(async () => {
  const realFetch = global.fetch;
  const outboundCalls = [];

  // Mock outbound fetch to Chatwoot API while letting local test requests hit Express.
  global.fetch = async (url, opts) => {
    if (String(url).startsWith('http://chatwoot.test:3001')) {
      outboundCalls.push({
        url: String(url),
        method: opts.method,
        headers: opts.headers,
        body: JSON.parse(opts.body),
      });
      return { ok: true, status: 200, json: async () => ({ id: 999 }) };
    }
    return realFetch(url, opts);
  };

  // 1. Unit checks: token verification, event filtering, human handoff detection
  ok('verifyWebhookToken accepts exact match', chatwoot.verifyWebhookToken('webhook-shared-secret-xyz-123456'));
  ok('verifyWebhookToken rejects wrong token', !chatwoot.verifyWebhookToken('wrong-token'));
  ok('verifyWebhookToken rejects empty token', !chatwoot.verifyWebhookToken(''));

  const validPayload = {
    event: 'message_created',
    message_type: 'incoming',
    private: false,
    content: 'What spicy dishes do you have?',
    sender: { type: 'contact', id: 10 },
    account: { id: 1 },
    conversation: { id: 42, status: 'pending' },
  };

  ok('shouldHandleEvent accepts incoming pending message', chatwoot.shouldHandleEvent(validPayload));
  ok('shouldHandleEvent ignores outgoing messages', !chatwoot.shouldHandleEvent({ ...validPayload, message_type: 'outgoing' }));
  ok('shouldHandleEvent ignores private notes', !chatwoot.shouldHandleEvent({ ...validPayload, private: true }));
  ok('shouldHandleEvent ignores open (human-handled) conversations', !chatwoot.shouldHandleEvent({ ...validPayload, conversation: { id: 42, status: 'open' } }));
  ok('shouldHandleEvent ignores agent_bot sender (loop guard)', !chatwoot.shouldHandleEvent({ ...validPayload, sender: { type: 'agent_bot', id: 1 } }));
  ok('shouldHandleEvent ignores non-message_created events', !chatwoot.shouldHandleEvent({ ...validPayload, event: 'conversation_status_changed' }));

  ok('wantsHumanAgent matches English request', chatwoot.wantsHumanAgent('Can I talk to a human agent please?'));
  ok('wantsHumanAgent matches single keyword', chatwoot.wantsHumanAgent('manager'));
  ok('wantsHumanAgent matches Roman Urdu request', chatwoot.wantsHumanAgent('mujhe kisi insaan se baat karni hai'));
  ok('wantsHumanAgent matches Roman Urdu banda', chatwoot.wantsHumanAgent('real banda bulao'));
  ok('wantsHumanAgent does not trigger on menu question', !chatwoot.wantsHumanAgent('What spicy dishes do you recommend?'));

  // 2. Service test: normal AI reply + history recording
  outboundCalls.length = 0;
  const res1 = await chatwoot.handleWebhookEvent(validPayload);
  ok('handleWebhookEvent handled AI message', res1.handled === true && res1.handoff === false && res1.mode === 'ai');
  ok('handleWebhookEvent posted reply to Chatwoot messages API', outboundCalls.length === 1 && outboundCalls[0].url === 'http://chatwoot.test:3001/api/v1/accounts/1/conversations/42/messages');
  ok('outbound request includes api_access_token header', outboundCalls[0].headers.api_access_token === 'bot-secret-token-123');
  ok('formatted reply includes dish name, price, and per-portion calories', /Chicken Karahi/.test(outboundCalls[0].body.content) && /From Rs\. 1,100/.test(outboundCalls[0].body.content) && /Half: 650 kcal/.test(outboundCalls[0].body.content));

  // Follow-up turn should pass recorded history into chatbot.chat
  await chatwoot.handleWebhookEvent({ ...validPayload, content: 'How many calories in full?' });
  ok('multi-turn history passed to chatbot.chat', Array.isArray(lastChatArgs.history) && lastChatArgs.history.length === 2 && lastChatArgs.history[0].role === 'user');

  // 3. Service test: automatic human handoff
  outboundCalls.length = 0;
  const handoffRes = await chatwoot.handleWebhookEvent({
    ...validPayload,
    content: 'I want to talk to a human agent',
  });
  ok('handleWebhookEvent triggers human handoff', handoffRes.handled === true && handoffRes.handoff === true);
  ok('handoff posts message AND toggles status to open', outboundCalls.length === 2 && outboundCalls[0].url.endsWith('/messages') && outboundCalls[1].url.endsWith('/toggle_status') && outboundCalls[1].body.status === 'open');

  // 4. HTTP route test via Express
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/chatwoot/webhook`;

  const post = async (url, body, headers = {}) => {
    const r = await realFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };

  let r = await post(base, validPayload);
  ok('POST /api/chatwoot/webhook rejects missing token with 401', r.status === 401);

  r = await post(`${base}?token=bad-token`, validPayload);
  ok('POST /api/chatwoot/webhook rejects wrong token with 401', r.status === 401);

  r = await post(`${base}?token=${process.env.CHATWOOT_WEBHOOK_SECRET}`, { ...validPayload, message_type: 'outgoing' });
  ok('POST /api/chatwoot/webhook ignores outgoing message with 200', r.status === 200 && r.body.ignored === true);

  outboundCalls.length = 0;
  r = await post(`${base}?token=${process.env.CHATWOOT_WEBHOOK_SECRET}`, validPayload);
  ok('POST /api/chatwoot/webhook accepts valid incoming event with 200', r.status === 200 && r.body.accepted === true);

  // Give async handler a tick to complete
  await new Promise((resolve) => setTimeout(resolve, 50));
  ok('async webhook handler delivered reply to Chatwoot', outboundCalls.length === 1 && /Chicken Karahi/.test(outboundCalls[0].body.content));

  server.close();
  global.fetch = realFetch;
  console.log(`\nALL ${n} CHATWOOT TESTS PASSED`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
