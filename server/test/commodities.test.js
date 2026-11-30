import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
const realFetch = globalThis.fetch;
const seen = [];
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const FUT = { 'GC=F': [4000, 180000, 0.012], 'CL=F': [62, 300000, 0.022], 'SI=F': [50, 60000, 0.025] };
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes('yahoo')) {
    const sym = decodeURIComponent(u.split('/chart/')[1].split('?')[0]);
    seen.push(sym);
    const f = FUT[sym];
    if (!f) return json({ chart: { result: null, error: { description: 'No data found, symbol may be delisted' } } }, 404);
    const n = 120;
    return json({ chart: { result: [{
      meta: { regularMarketPrice: f[0], regularMarketTime: Math.floor(Date.now() / 1000) - 7200, chartPreviousClose: f[0] * 0.995 },
      timestamp: Array.from({ length: n }, (_, i) => i),
      indicators: { quote: [{ close: Array.from({ length: n }, (_, i) => f[0] * Math.exp(f[2] * Math.sin(i * 2.3) * 1.3)), volume: Array(n).fill(f[1]), high: Array(n).fill(f[0]), low: Array(n).fill(f[0]) }] },
    }], error: null } });
  }
  return realFetch(url, opts);
};

const { getSnapshot, inferAssetClass } = await import('../src/marketData.js');
const { analyze } = await import('../src/engine.js');
const { default: app } = await import('../src/index.js');
const server = app.listen(0);
const post = (p, b) => realFetch(`http://127.0.0.1:${server.address().port}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json() }));
test.after(() => server.close());

test('gold futures: Yahoo GC=F, contracts converted to ounces', async () => {
  assert.equal(inferAssetClass('GOLD'), 'commodity');
  const s = await getSnapshot('GOLD', 'commodity');
  assert.ok(seen.includes('GC=F'));
  assert.equal(s.assetClass, 'commodity');
  assert.equal(s.unit, 'oz');
  assert.equal(s.volume24hBase, 180000 * 100);
  assert.match(s.sourceLabel, /COMEX gold futures.*delayed about 10 minutes/);
  const r = analyze(s, { quantity: 1000, horizon: 'now' });
  assert.equal(r.asset.unit, 'oz');
  assert.ok(r.scenarios[0].headline.costPct < 0.5, `1,000 oz cost ${r.scenarios[0].headline.costPct}`);
  assert.ok(r.methodology.notes.some((n) => n.includes('contract = 100 oz')));
});

test('oil: barrels, and unknown commodity rejected', async () => {
  const s = await getSnapshot('WTI', 'commodity');
  assert.equal(s.unit, 'barrels');
  assert.equal(s.volume24hBase, 300000 * 1000);
  await assert.rejects(getSnapshot('UNOBTAINIUM', 'commodity'), (e) => e.status === 400);
});

test('analyze + compare work for commodities by USD amount', async () => {
  const a = await post('/api/analyze', { symbol: 'SILVER', assetClass: 'commodity', valueUsd: 1_000_000, horizon: '4h' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(Math.round(a.body.report.position.quantity), 20000);
  const c = await post('/api/compare', { valueUsd: 250000, horizon: 'now', assets: [{ symbol: 'GOLD', assetClass: 'commodity' }, { symbol: 'WTI', assetClass: 'commodity' }, { symbol: 'ABC-DEMO', assetClass: 'demo' }] });
  assert.equal(c.status, 200);
  assert.equal(c.body.rows.filter((r) => !r.error).length, 3);
  assert.equal(c.body.rows.find((r) => r.symbol === 'GOLD').unit, 'oz');
});
