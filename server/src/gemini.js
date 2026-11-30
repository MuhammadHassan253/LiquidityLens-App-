// Direct Google Gemini API client used by every Gemini feature:
// function calling (assistant), vision (portfolio screenshots), Google Search grounding (news)
// and the explainer.
//
// Free API keys have small per-model limits, so:
// - "limit reached" (429) moves straight on to the next key, then the next model (each model and
//   each key/project has its own quota); nothing is retried on the same model and key.
// - GEMINI_API_KEY may hold several keys separated by commas (e.g. one per teammate).
// - Busy servers (5xx) are retried once after a short pause.

const BASE = () => (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
const FALLBACKS = ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];
const LITE_FIRST = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-3.5-flash', 'gemini-2.5-flash'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function geminiKeys() {
  return (process.env.GEMINI_API_KEY || '').split(',').map((k) => k.trim()).filter(Boolean);
}

export function geminiLive() {
  return geminiKeys().length > 0;
}

function primaryModel() {
  if (process.env.GEMINI_MODEL) return process.env.GEMINI_MODEL;
  if (process.env.AI_MODEL && /^gemini/i.test(process.env.AI_MODEL)) return process.env.AI_MODEL;
  return 'gemini-flash-latest';
}

/** lite: start with the cheaper flash-lite models (higher free limits) for small tasks. */
export function geminiModelChain({ lite = false } = {}) {
  const extra = (process.env.AI_FALLBACK_MODELS || '').split(',').map((m) => m.trim()).filter((m) => /^gemini/i.test(m));
  const first = lite ? (process.env.GEMINI_LITE_MODEL ? [process.env.GEMINI_LITE_MODEL] : []) : [primaryModel()];
  return [...new Set([...first, ...extra, ...(lite ? LITE_FIRST : FALLBACKS)])];
}

export class GeminiUnavailable extends Error {
  constructor(msg = 'Gemini is not configured. Add GEMINI_API_KEY to the server environment.') {
    super(msg);
    this.status = 503;
    this.code = 'GEMINI_UNAVAILABLE';
  }
}

function friendly(err) {
  if (err.status === 429) {
    const e = new Error('Gemini’s free limit is used up for now. Wait about a minute and try again, or add another API key (GEMINI_API_KEY=key1,key2).');
    e.status = 429;
    e.detail = err.message;
    return e;
  }
  return err;
}

/**
 * Calls generateContent and returns { response, model }.
 * body: { systemInstruction, contents, tools, toolConfig, generationConfig }
 */
export async function generate(body, { timeoutMs = Number(process.env.AI_TIMEOUT_MS || 30000), lite = false } = {}) {
  const keys = geminiKeys();
  if (!keys.length) throw new GeminiUnavailable();
  let lastErr;
  let mainErr = null; // the most useful error: not a "model not found" one
  for (const model of geminiModelChain({ lite })) {
    keyLoop: for (let k = 0; k < keys.length; k++) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch(`${BASE()}/models/${encodeURIComponent(model)}:generateContent`, {
            method: 'POST',
            signal: AbortSignal.timeout(timeoutMs),
            headers: { 'content-type': 'application/json', 'x-goog-api-key': keys[k] },
            body: JSON.stringify(body),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok) {
            const err = new Error(`Gemini ${res.status} (${model}${keys.length > 1 ? `, key ${k + 1}` : ''}): ${json?.error?.message || 'request failed'}`);
            err.status = res.status;
            throw err;
          }
          if (!json.candidates?.length) {
            const reason = json.promptFeedback?.blockReason;
            const err = new Error(`Gemini returned no answer (${model})${reason ? `: ${reason}` : ''}`);
            err.status = reason ? 422 : 502;
            throw err;
          }
          return { response: json, model };
        } catch (caught) {
          // A timeout arrives as a DOMException whose message cannot be changed: wrap it.
          const err = caught.name === 'TimeoutError' || caught.name === 'AbortError'
            ? Object.assign(new Error(`Gemini timed out after ${Math.round(timeoutMs / 1000)}s (${model})`), { status: 504 })
            : caught;
          lastErr = err;
          console.warn(`[gemini] ${err.message.slice(0, 220)}`);
          if (err.status !== 404 && err.status !== 400 && !mainErr) mainErr = err;
          if (err.status === 404 || err.status === 400) break keyLoop; // model not available → next model
          if (err.status === 422) throw err;
          if (err.status === 429 || err.status === 401 || err.status === 403) continue keyLoop; // this key is out → next key
          if (err.status === 504) break keyLoop; // too slow → next model
          if (!(err.status >= 500)) throw err;
          if (attempt === 0) await sleep(800);
        }
      }
    }
  }
  throw friendly(mainErr || lastErr);
}

export function textOf(response) {
  return (response.candidates?.[0]?.content?.parts || []).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim();
}

export function functionCallOf(response) {
  return (response.candidates?.[0]?.content?.parts || []).find((p) => p.functionCall)?.functionCall || null;
}

export function parseJson(text) {
  const start = text.search(/[[{]/);
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (start < 0 || end <= start) throw new Error('Gemini did not return JSON');
  return JSON.parse(text.slice(start, end + 1));
}

export const LANG_RULE = {
  en: 'Write in simple English.',
  ur: 'Write every sentence in Urdu (Urdu script, not Roman Urdu), simple everyday words. Keep all numbers in Western digits (0-9) exactly as given, keep $ and % signs, and keep tickers like BTC or TSLA in English letters.',
};
export const langRule = (lang) => LANG_RULE[lang] || LANG_RULE.en;
export const normLang = (lang) => (lang === 'ur' ? 'ur' : 'en');
