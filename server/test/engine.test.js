import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, walkBook, transformBids } from '../src/engine.js';
import { demoSnapshot } from '../src/marketData.js';
import { canonicalize, hashableReportString } from '../../shared/canonical.js';
import { hashReport } from '../src/hash.js';

test('demo reproduces proposal example: 1,000 ABC @ $10 -> $9,165 (-$835, 8.35%)', () => {
  const r = analyze(demoSnapshot(), { quantity: 1000, horizon: 'now' });
  const n = r.scenarios.find((s) => s.key === 'normal');
  assert.equal(r.position.displayedValue, 10000);
  assert.equal(n.headline.netProceeds, 9165);
  assert.equal(n.headline.costAbs, 835);
  assert.equal(n.headline.costPct, 8.35);
});

test('scenarios are ordered: normal >= volatile >= stressed proceeds', () => {
  for (const h of ['now', '1h', '4h', '24h', '7d']) {
    const r = analyze(demoSnapshot(), { quantity: 1000, horizon: h });
    const [n, v, s] = r.scenarios.map((x) => x.headline.netProceeds);
    assert.ok(n >= v && v >= s, `${h}: ${n} ${v} ${s}`);
  }
});

test('longer horizon never costs more than unrealistic short horizon for big positions', () => {
  const now = analyze(demoSnapshot(), { quantity: 1000, horizon: 'now' });
  const day = analyze(demoSnapshot(), { quantity: 1000, horizon: '24h' });
  assert.ok(day.scenarios[0].headline.costPct < now.scenarios[0].headline.costPct);
});

test('bigger position => higher or equal cost and lower score', () => {
  const small = analyze(demoSnapshot(), { quantity: 50, horizon: 'now' });
  const big = analyze(demoSnapshot(), { quantity: 2000, horizon: 'now' });
  assert.ok(big.scenarios[0].headline.costPct >= small.scenarios[0].headline.costPct);
  assert.ok(big.score.value < small.score.value);
});

test('book exhaustion is detected and valued conservatively', () => {
  const w = walkBook([[10, 1], [9, 1]], 3);
  assert.equal(w.bookExhausted, true);
  assert.equal(w.unfilledQty, 1);
  assert.equal(w.proceeds, 10 + 9 + 9 * 0.9);
});

test('scenario transform widens spread and cuts size', () => {
  const t = transformBids([[99, 10]], 100, 2, { spreadMultiplier: 3, depthMultiplier: 0.5, priceDistanceStretch: 1 });
  assert.deepEqual(t, [[97, 5]]);
});

test('fees reduce proceeds', () => {
  const a = analyze(demoSnapshot(), { quantity: 1000, horizon: 'now' });
  const b = analyze(demoSnapshot(), { quantity: 1000, horizon: 'now', feeBps: 10 });
  assert.equal(b.scenarios[0].headline.netProceeds, Math.round(9165 * 0.999 * 100) / 100);
  assert.ok(b.scenarios[0].headline.netProceeds < a.scenarios[0].headline.netProceeds);
});

test('invalid quantity rejected', () => {
  assert.throws(() => analyze(demoSnapshot(), { quantity: -1 }), /positive/);
});

test('canonical JSON is key-order independent and excludes registration', () => {
  assert.equal(canonicalize({ b: 1, a: [2, { d: 1, c: 2 }] }), '{"a":[2,{"c":2,"d":1}],"b":1}');
  const r = analyze(demoSnapshot(), { quantity: 1000, horizon: 'now' });
  const h1 = hashReport(r);
  const shuffled = JSON.parse(JSON.stringify(r, Object.keys(r).reverse()));
  assert.equal(hashReport({ ...r, registration: { txHash: '0x1' } }), h1);
  assert.equal(hashableReportString(JSON.parse(JSON.stringify(r))), hashableReportString(r));
  assert.notEqual(hashReport({ ...r, score: { ...r.score, value: r.score.value + 0.01 } }), h1);
  void shuffled;
});

test('buy price: paper vs real P&L, break-even, profit turning into loss', () => {
  const r = analyze(demoSnapshot(), { quantity: 1000, horizon: 'now', buyPrice: 9.5 });
  assert.equal(r.pnl.costBasis, 9500);
  assert.equal(r.pnl.paper.pnlAbs, 500); // 10,000 on screen vs 9,500 paid
  assert.equal(r.pnl.byScenario.normal.pnlAbs, -335); // 9,165 received vs 9,500 paid
  assert.equal(r.pnl.profitTurnsToLoss, true);
  assert.ok(Math.abs(r.pnl.breakEvenPrice - 9.5 / 0.9165) < 1e-3);
  const noBuy = analyze(demoSnapshot(), { quantity: 1000, horizon: 'now' });
  assert.equal(noBuy.pnl, undefined);
});

test('best time to sell curve covers every horizon and picks a feasible cheapest', () => {
  const r = analyze(demoSnapshot(), { quantity: 1000, horizon: 'now' });
  assert.deepEqual(r.horizonCurve.map((c) => c.key), ['now', '1h', '4h', '24h', '7d']);
  assert.equal(r.horizonCurve[0].normalCostPct, 8.35);
  assert.equal(r.horizonCurve.find((c) => c.key === '1h').feasibility, 'UNREALISTIC');
  assert.ok(['24h', '7d'].includes(r.horizonCurveCheapest));
  assert.ok(r.horizonCurve.find((c) => c.key === '7d').priceRisk1SigmaPct > r.horizonCurve[0].priceRisk1SigmaPct);
  assert.ok(r.market.sparkline.points.length >= 20 && r.market.sparkline.points.length <= 50);
});
