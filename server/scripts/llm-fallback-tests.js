// Unit tests for multi-provider LLM fallback order (Groq -> OpenRouter -> Cohere).
// Run: node scripts/llm-fallback-tests.js
const assert = require('assert');
const llm = require('../services/llmFallback');

let n = 0;
const ok = (name, cond) => {
  assert(cond, `FAILED: ${name}`);
  console.log('PASS', ++n, name);
};

(async () => {
  const realFetch = global.fetch;

  // Clear env vars for deterministic offline unit tests
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.COHERE_API_KEY;

  ok('hasAnyLlmKey false when no keys set', !llm.hasAnyLlmKey());
  ok('hasFallbackKey false when no fallback keys set', !llm.hasFallbackKey());

  // JSON parsing helpers
  ok('parseJsonReply handles raw JSON', llm._internal.parseJsonReply('{"reply":"Hi"}', 'test').reply === 'Hi');
  ok('parseJsonReply strips markdown code fences', llm._internal.parseJsonReply('```json\n{"reply":"Fenced"}\n```', 'test').reply === 'Fenced');
  ok('parseJsonReply extracts JSON wrapped in prose', llm._internal.parseJsonReply('Here is JSON: {"reply":"Extracted"} thanks', 'test').reply === 'Extracted');

  process.env.GROQ_API_KEY = 'test-groq';
  process.env.OPENROUTER_API_KEY = 'test-openrouter';
  process.env.COHERE_API_KEY = 'test-cohere';

  ok('hasFallbackKey true when fallback keys set', llm.hasFallbackKey());
  ok('hasAnyLlmKey true when only fallback keys set', llm.hasAnyLlmKey());

  // 1. Groq succeeds first -> OpenRouter & Cohere are not called
  let calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '{"reply":"From Groq","item_refs":[],"show_checkout":false}' } }] }),
    };
  };
  let res = await llm.callFallbackProviders({ system: 'sys', prompt: 'hi' });
  ok('tries Groq first and succeeds', calls.length === 1 && calls[0].includes('api.groq.com') && res.parsed.reply === 'From Groq');

  // 2. Groq returns 429 -> fails over to OpenRouter
  calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('api.groq.com')) {
      return { ok: false, status: 429, json: async () => ({ error: { message: 'rate limited' } }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ model: 'openrouter/free-model', choices: [{ message: { content: '{"reply":"From OpenRouter"}' } }] }),
    };
  };
  res = await llm.callFallbackProviders({ system: 'sys', prompt: 'hi' });
  ok('fails over from Groq to OpenRouter', calls.length === 2 && calls[1].includes('openrouter.ai') && res.parsed.reply === 'From OpenRouter');

  // 3. Groq + OpenRouter fail -> fails over to Cohere
  calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('api.cohere.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ message: { content: [{ type: 'text', text: '{"reply":"From Cohere"}' }] } }),
      };
    }
    return { ok: false, status: 503, json: async () => ({ error: { message: 'unavailable' } }) };
  };
  res = await llm.callFallbackProviders({ system: 'sys', prompt: 'hi' });
  ok('fails over from Groq & OpenRouter to Cohere', calls.length === 3 && calls[2].includes('api.cohere.com') && res.parsed.reply === 'From Cohere');

  global.fetch = realFetch;
  console.log(`\nALL ${n} LLM FALLBACK TESTS PASSED`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
