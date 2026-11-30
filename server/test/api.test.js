// Full API flow with Binance-format responses mocked, plus a fake OpenAI-compatible model server.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// ---- fake AI server (OpenAI-compatible) ----
let lastPrompt = '';
const ai = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const j = JSON.parse(body);
    lastPrompt = j.messages.map((m) => m.content).join('\n');
    const isExplain = j.messages[0].content.includes('Return ONLY a JSON object');
    const content = isExplain
      ? '```json\n' + JSON.stringify({
          headline: 'Exiting quickly costs about 0.5% here.',
          summary: 'Model summary.', whyThisRating: ['a'], keyIndicators: [{ name: 'Spread', value: '1 bps', meaning: 'tight' }],
          scenarioComparison: 'x', whatChangesTheOutcome: ['y'], caveats: ['z'],
        }) + '\n```'
      : 'The spread is tight.';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
});
await new Promise((r) => ai.listen(0, r));
process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'openai';
process.env.OPENAI_API_KEY = 'test';
process.env.OPENAI_BASE_URL = `http://127.0.0.1:${ai.address().port}/v1`;

// ---- mock Binance (exact public API response shapes) ----
const realFetch = globalThis.fetch;
let binanceDown = false;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (!u.includes('binance')) return realFetch(url, opts);
  if (binanceDown) throw new TypeError('fetch failed');
  const sym = new URL(u).searchParams.get('symbol');
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  if (sym === 'NOPEUSDT') return json({ code: -1121, msg: 'Invalid symbol.' }, 400);
  if (u.includes('/ticker/24hr')) return json({ symbol: sym, priceChangePercent: '-1.20', lastPrice: '30.000', bidPrice: '29.99', askPrice: '30.01', highPrice: '31', lowPrice: '29', volume: '2500000.00', quoteVolume: '75000000.00', count: 120000 });
  if (u.includes('/depth')) {
    const bids = [], asks = [];
    for (let i = 0; i < 2000; i++) { bids.push([(29.99 - i * 0.01).toFixed(2), (300 + i).toFixed(2)]); asks.push([(30.01 + i * 0.01).toFixed(2), '300.00']); }
    return json({ lastUpdateId: 1, bids, asks });
  }
  if (u.includes('/klines')) return json(Array.from({ length: 168 }, (_, i) => [i, '30', '30.5', '29.5', String(30 + Math.sin(i) * 0.3), '10000', i + 1, '300000', 100, '0', '0', '0']));
  return json({}, 404);
};

const { default: app } = await import('../src/index.js');
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const post = (p, b) => realFetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json() }));
const get = (p) => realFetch(base + p).then(async (r) => ({ status: r.status, body: await r.json() }));

test.after(() => { server.close(); ai.close(); });

test('config + health', async () => {
  const c = await get('/api/config');
  assert.ok(c.body.assets.length >= 5);
  const h = await get('/api/health');
  assert.equal(h.body.ai.provider, 'openai');
});

let reportId, hash;
test('analyze live pair (mocked Binance)', async () => {
  const r = await post('/api/analyze', { symbol: 'avaxusdt', quantity: 5000, horizon: '4h' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.report.asset.source, 'binance');
  assert.equal(r.body.report.market.bestBid, 29.99);
  assert.equal(r.body.report.market.depth.levels, 2000);
  assert.match(r.body.fingerprint.reportHash, /^0x[0-9a-f]{64}$/);
  assert.match(r.body.fingerprint.metadata, /^AVAXUSDT\|v1\|(LOW|MODERATE|HIGH|SEVERE)\|\d+$/);
  reportId = r.body.report.id; hash = r.body.fingerprint.reportHash;
});

test('explain with live (fake) model, JSON in code fence parsed, hash changes', async () => {
  const r = await post(`/api/reports/${reportId}/explain`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.report.explanation.provider, 'openai');
  assert.equal(r.body.report.explanation.content.headline, 'Exiting quickly costs about 0.5% here.');
  assert.ok(!lastPrompt.includes('bookExcerpt'), 'bulky book not sent to model');
  assert.notEqual(r.body.fingerprint.reportHash, hash);
  hash = r.body.fingerprint.reportHash;
});

test('ask is grounded and does not change report', async () => {
  const r = await post(`/api/reports/${reportId}/ask`, { question: 'Why is the spread important?' });
  assert.equal(r.body.answer, 'The spread is tight.');
  const g = await get(`/api/reports/${reportId}`);
  assert.equal(g.body.fingerprint.reportHash, hash);
});

test('registration: rejects wrong hash, accepts right one, then locks report', async () => {
  const tx = '0x' + 'ab'.repeat(32);
  const bad = await post(`/api/reports/${reportId}/registration`, { txHash: tx, chainId: 43113, reportHash: '0x' + '00'.repeat(32) });
  assert.equal(bad.status, 409);
  const ok = await post(`/api/reports/${reportId}/registration`, { txHash: tx, chainId: 43113, contractAddress: '0x' + '11'.repeat(20), reportHash: hash });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.fingerprint.reportHash, hash, 'registration block excluded from hash');
  const locked = await post(`/api/reports/${reportId}/explain`, {});
  assert.equal(locked.status, 409);
  const list = await get('/api/reports');
  assert.ok(list.body.find((x) => x.id === reportId).registered);
});

test('invalid symbol -> 400; outage -> cached snapshot', async () => {
  const bad = await post('/api/analyze', { symbol: 'NOPEUSDT', quantity: 1 });
  assert.equal(bad.status, 400);
  binanceDown = true;
  const cached = await post('/api/analyze', { symbol: 'AVAXUSDT', quantity: 10, horizon: 'now' });
  assert.equal(cached.status, 200);
  assert.equal(cached.body.report.asset.source, 'binance-cache');
  const none = await post('/api/analyze', { symbol: 'XYZUSDT', quantity: 10 });
  assert.equal(none.status, 502);
  binanceDown = false;
});

test('demo asset works offline', async () => {
  const r = await post('/api/analyze', { symbol: 'ABC-DEMO', quantity: 1000, horizon: 'now' });
  assert.equal(r.body.report.scenarios[0].headline.netProceeds, 9165);
});
