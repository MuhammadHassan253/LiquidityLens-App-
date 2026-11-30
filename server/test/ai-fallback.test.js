// Gemini busy (503) on the first model → retry → next model answers.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.AI_PROVIDER = 'gemini';
process.env.GEMINI_API_KEY = 'k';
process.env.AI_MODEL = 'gemini-flash-latest';
const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (!u.includes('generativelanguage')) return realFetch(url, opts);
  const model = decodeURIComponent(u.split('/models/')[1].split(':')[0]);
  calls.push(model);
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
  if (model === 'gemini-flash-latest') return json({ error: { message: 'This model is currently experiencing high demand.' } }, 503);
  const isExplain = JSON.parse(opts.body).systemInstruction.parts[0].text.includes('Return ONLY a JSON object');
  const text = isExplain
    ? JSON.stringify({ headline: 'Selling now costs 8.35%.', summary: 's', whyThisRating: ['a'], keyIndicators: [], scenarioComparison: 'c', whatChangesTheOutcome: ['w'], caveats: ['x'] })
    : 'Because buyers are thin.';
  return json({ candidates: [{ content: { parts: [{ text }] } }] });
};

const { analyze } = await import('../src/engine.js');
const { demoSnapshot } = await import('../src/marketData.js');
const { explain, ask } = await import('../src/explainer.js');

test('busy model is retried, then the next model answers', async () => {
  const r = analyze(demoSnapshot(), { quantity: 1000, horizon: 'now' });
  const e = await explain(r);
  assert.equal(e.provider, 'gemini');
  assert.equal(e.model, 'gemini-3.5-flash');
  assert.equal(e.content.headline, 'Selling now costs 8.35%.');
  assert.deepEqual(calls.slice(0, 3), ['gemini-flash-latest', 'gemini-flash-latest', 'gemini-3.5-flash']);
  const a = await ask(r, 'why?');
  assert.equal(a.answer, 'Because buyers are thin.');
});
