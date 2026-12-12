// Multi-provider LLM JSON fallback chain used when Gemini is unavailable or rate-limited.
// Order: Groq -> OpenRouter -> Cohere.
// Each provider is only attempted when its corresponding API key env var is set.

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const COHERE_URL = 'https://api.cohere.com/v2/chat';

const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
const DEFAULT_OPENROUTER_MODEL = 'openrouter/free';
const DEFAULT_COHERE_MODEL = 'command-a-03-2025';

function timeoutMs() {
  return Number(process.env.LLM_FALLBACK_TIMEOUT_MS || process.env.GEMINI_TIMEOUT_MS) || 20000;
}

function hasFallbackKey() {
  return Boolean(process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || process.env.COHERE_API_KEY);
}

function hasAnyLlmKey() {
  return Boolean(process.env.GEMINI_API_KEY || hasFallbackKey());
}

function buildSystemWithSchema(system, schema) {
  if (!schema) return system;
  return `${system}\n\nOUTPUT FORMAT (strict): Return ONLY a single valid JSON object (no markdown fences, no commentary) conforming to this JSON Schema:\n${JSON.stringify(schema)}`;
}

function parseJsonReply(rawText, label) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Some models wrap JSON in brief prose; extract the outermost JSON object if present.
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error(`${label} did not return valid JSON`);
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  }

  if (typeof parsed?.reply !== 'string' || !parsed.reply.trim()) {
    throw new Error(`${label} returned an empty reply`);
  }
  return parsed;
}

async function fetchJsonWithTimeout(url, options, label) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs());
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = payload?.error?.message || payload?.message || 'request failed';
      const err = new Error(`${label} HTTP ${res.status}: ${msg}`);
      err.status = res.status;
      throw err;
    }
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq({ system, prompt, schema, maxTokens = 1200 }) {
  const model = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
  const label = `Groq (${model})`;
  const payload = await fetchJsonWithTimeout(
    GROQ_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        response_format: { type: 'json_object' },
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: buildSystemWithSchema(system, schema) },
          { role: 'user', content: prompt },
        ],
      }),
    },
    label
  );
  const text = payload?.choices?.[0]?.message?.content;
  const parsed = parseJsonReply(text, label);
  return { parsed, model, provider: label };
}

async function callOpenRouter({ system, prompt, schema, maxTokens = 1200 }) {
  const model = process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL;
  const label = `OpenRouter (${model})`;
  const referer = String(process.env.CLIENT_URL || 'http://localhost:3000').split(',')[0].trim();
  const payload = await fetchJsonWithTimeout(
    OPENROUTER_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        'HTTP-Referer': referer,
        'X-Title': 'Bazm RMS',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: buildSystemWithSchema(system, schema) },
          { role: 'user', content: prompt },
        ],
      }),
    },
    label
  );
  const resolvedModel = payload?.model || model;
  const text = payload?.choices?.[0]?.message?.content;
  const parsed = parseJsonReply(text, `OpenRouter (${resolvedModel})`);
  return { parsed, model: resolvedModel, provider: `OpenRouter (${resolvedModel})` };
}

async function callCohere({ system, prompt, schema, maxTokens = 1200 }) {
  const model = process.env.COHERE_MODEL || DEFAULT_COHERE_MODEL;
  const label = `Cohere (${model})`;
  const payload = await fetchJsonWithTimeout(
    COHERE_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.COHERE_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        response_format: { type: 'json_object' },
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: buildSystemWithSchema(system, schema) },
          { role: 'user', content: prompt },
        ],
      }),
    },
    label
  );
  const contentBlocks = Array.isArray(payload?.message?.content) ? payload.message.content : [];
  const text = contentBlocks.map((b) => (typeof b?.text === 'string' ? b.text : '')).join('');
  const parsed = parseJsonReply(text, label);
  return { parsed, model, provider: label };
}

async function callFallbackProviders({ system, prompt, schema, maxTokens = 1200 }) {
  const attempts = [];
  if (process.env.GROQ_API_KEY) attempts.push({ name: 'Groq', fn: callGroq });
  if (process.env.OPENROUTER_API_KEY) attempts.push({ name: 'OpenRouter', fn: callOpenRouter });
  if (process.env.COHERE_API_KEY) attempts.push({ name: 'Cohere', fn: callCohere });

  if (!attempts.length) {
    throw new Error('No fallback LLM API keys configured');
  }

  let lastErr;
  for (const { name, fn } of attempts) {
    try {
      return await fn({ system, prompt, schema, maxTokens });
    } catch (err) {
      lastErr = err;
      console.warn(`[llm-fallback] ${name} failed:`, err.message);
    }
  }
  throw lastErr;
}

module.exports = {
  hasFallbackKey,
  hasAnyLlmKey,
  callFallbackProviders,
  _internal: { callGroq, callOpenRouter, callCohere, parseJsonReply, buildSystemWithSchema },
};
