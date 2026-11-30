// US stocks: Alpaca path, Yahoo fallback, modeled depth, compare endpoint. All network mocked.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.ALPACA_API_KEY_ID = 'k';
process.env.ALPACA_API_SECRET_KEY = 's';

const realFetch = globalThis.fetch;
const calls = [];
let alpacaDown = false;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const days = (n, price, vol) => Array.from({ length: n }, (_, i) => ({
  t: new Date(Date.now() - (n - i) * 864e5).toISOString(), o: price, h: price * 1.02, l: price * 0.98,
  c: price * (1 + 0.03 * Math.sin(i * 1.7)), v: vol, n: 500000, vw: price,
}));
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes('alpaca')) {
    calls.push({ u, h: opts?.headers });
    if (alpacaDown) return json({ message: 'service unavailable' }, 503);
    if (u.includes('ZZZZ')) return json({ message: 'invalid symbol' }, 422);
    if (u.includes('/snapshot')) return json({
      symbol: 'TSLA',
      latestTrade: { t: new Date().toISOString(), p: 350.0, s: 100 },
      latestQuote: { t: new Date().toISOString(), bp: 349.98, bs: 3, ap: 350.02, as: 2 },
      dailyBar: { o: 345, h: 352, l: 344, c: 350, v: 1e6, n: 9000 },
      prevDailyBar: { c: 345 },
    });
    if (u.includes('/bars')) return json({ bars: { TSLA: days(80, 350, 90e6) }, next_page_token: null });
  }
  if (u.includes('yahoo')) {
    calls.push({ u });
    const n = 120;
    return json({ chart: { result: [{
      meta: { symbol: 'NVDA', regularMarketPrice: 180, regularMarketTime: Math.floor(Date.now() / 1000) - 3 * 86400, chartPreviousClose: 178, longName: 'NVIDIA Corporation' },
      timestamp: Array.from({ length: n }, (_, i) => 1.7e9 + i * 86400),
      indicators: { quote: [{ close: Array.from({ length: n }, (_, i) => 180 * (1 + 0.025 * Math.cos(i))), volume: Array(n).fill(200e6), high: Array(n).fill(185), low: Array(n).fill(175) }] },
    }], error: null } });
  }
  if (u.includes('binance')) {
    const sym = new URL(u).searchParams.get('symbol');
    if (u.includes('/ticker/24hr')) return json({ symbol: sym, priceChangePercent: '1', lastPrice: '30', volume: '2500000', quoteVolume: '75000000', count: 1, highPrice: '31', lowPrice: '29' });
    if (u.includes('/depth')) {
      const bids = [], asks = [];
      for (let i = 0; i < 2000; i++) { bids.push([(29.99 - i * 0.01).toFixed(2), '300']); asks.push([(30.01 + i * 0.01).toFixed(2), '300']); }
      return json({ bids, asks });
    }
    if (u.includes('/klines')) return json(Array.from({ length: 168 }, (_, i) => [i, '30', '30', '30', String(30 + Math.sin(i) * 0.3), '1']));
  }
  return realFetch(url, opts);
};

const { getSnapshot, inferAssetClass } = await import('../src/marketData.js');
const { analyze } = await import('../src/engine.js');
const { default: app } = await import('../src/index.js');
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const post = (p, b) => realFetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json() }));
test.after(() => server.close());

test('asset class inference', () => {
  assert.equal(inferAssetClass('TSLA'), 'stock');
  assert.equal(inferAssetClass('BRK.B'), 'stock');
  assert.equal(inferAssetClass('LINKUSDT'), 'crypto');
  assert.equal(inferAssetClass('ETHBTC'), 'crypto');
  assert.equal(inferAssetClass('ABC-DEMO'), 'demo');
});

test('Alpaca: live IEX quote, SIP daily bars ending >15 min ago, auth headers', async () => {
  const s = await getSnapshot('TSLA', 'stock');
  assert.equal(s.source, 'alpaca');
  assert.equal(s.bestBid, 349.98);
  assert.equal(s.bestAsk, 350.02);
  assert.equal(s.volume24hBase, 90e6);
  assert.equal(s.returnsPerDay, 1);
  assert.match(s.depthModel.spreadSource, /live IEX/);
  const bars = calls.find((c) => c.u.includes('/bars'));
  assert.match(bars.u, /feed=sip/);
  const end = new Date(decodeURIComponent(bars.u.match(/end=([^&]+)/)[1]));
  assert.ok(Date.now() - end.getTime() >= 15 * 60 * 1000, 'SIP end must be >15 min old');
  assert.equal(bars.h['APCA-API-KEY-ID'], 'k');
  assert.ok(s.bids.length === 400 && s.bids[0][0] < s.bestBid + 1e-9);
});

test('stock exit cost: tiny for small orders, grows with size, slower horizon is cheaper', async () => {
  const s = await getSnapshot('TSLA', 'stock');
  const small = analyze(s, { quantity: 100, horizon: 'now' });
  const big = analyze(s, { quantity: 1_000_000, horizon: 'now' });
  const bigDay = analyze(s, { quantity: 1_000_000, horizon: '24h' });
  const c = (r) => r.scenarios[0].headline.costPct;
  assert.ok(c(small) < 0.05, `small ${c(small)}`);
  assert.ok(c(big) > c(small) * 10, `big ${c(big)}`);
  assert.ok(c(bigDay) < c(big), `24h ${c(bigDay)} vs now ${c(big)}`);
  assert.equal(small.asset.depthModel.type, 'sqrt-impact');
  assert.equal(small.market.volatility.returnInterval, 'daily');
  assert.ok(small.methodology.notes.some((n) => n.includes('modeled')));
});

test('Yahoo fallback when Alpaca is down; spread estimated, market closed detected', async () => {
  alpacaDown = true;
  const s = await getSnapshot('NVDA', 'stock');
  alpacaDown = false;
  assert.equal(s.source, 'yahoo');
  assert.equal(s.name, 'NVIDIA Corporation');
  assert.match(s.depthModel.spreadSource, /estimated \(1 bps/);
  assert.equal(s.depthModel.marketLikelyClosed, true);
  assert.match(s.sourceLabel, /Alpaca failed/);
});

test('unknown ticker -> 400', async () => {
  await assert.rejects(getSnapshot('ZZZZ', 'stock'), (e) => e.status === 400);
  await assert.rejects(getSnapshot('TOOLONGTICKER', 'stock'), (e) => e.status === 400);
});

test('compare endpoint ranks assets for the same USD amount', async () => {
  const r = await post('/api/compare', {
    valueUsd: 50000, horizon: 'now',
    assets: [{ symbol: 'TSLA', assetClass: 'stock' }, { symbol: 'AVAXUSDT', assetClass: 'crypto' }, { symbol: 'ABC-DEMO', assetClass: 'demo' }, { symbol: 'ZZZZ', assetClass: 'stock' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ok = r.body.rows.filter((x) => !x.error);
  assert.equal(ok.length, 3);
  for (let i = 1; i < ok.length; i++) assert.ok(ok[i - 1].score >= ok[i].score);
  assert.equal(r.body.rows.at(-1).symbol, 'ZZZZ');
  assert.ok(r.body.rows.at(-1).error);
  const tsla = ok.find((x) => x.symbol === 'TSLA');
  assert.ok(Math.abs(tsla.quantity * tsla.price - 50000) < 1);
  assert.equal(tsla.modeledDepth, true);
  const bad = await post('/api/compare', { valueUsd: 100, assets: [{ symbol: 'TSLA' }] });
  assert.equal(bad.status, 400);
});

test('analyze accepts assetClass for stocks', async () => {
  const r = await post('/api/analyze', { symbol: 'TSLA', assetClass: 'stock', quantity: 200, horizon: '1h' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.report.asset.assetClass, 'stock');
  assert.equal(r.body.report.market.volumeBasis, '20-session average daily volume');
});
