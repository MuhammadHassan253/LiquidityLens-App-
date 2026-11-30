import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/engine.js';
import { demoSnapshot } from '../src/marketData.js';
import { groundingCheck, ruleBasedExplanation, explain } from '../src/explainer.js';

const report = analyze(demoSnapshot(), { quantity: 1000, horizon: 'now' });

test('grounding: real figures pass, invented figures are caught', () => {
  const ok = groundingCheck('You would receive $9,165, losing $835 (8.35%). Spread is 40 bps.', report);
  assert.equal(ok.passed, true, JSON.stringify(ok));
  assert.ok(ok.numbersChecked >= 3);
  const bad = groundingCheck('You would receive $9,400 and the price will rise 37.2%.', report);
  assert.equal(bad.passed, false);
  assert.deepEqual(bad.ungrounded.sort(), ['$9,400', '37.2%'].sort());
});

test('rule-based explanation is fully grounded', () => {
  const e = ruleBasedExplanation(report);
  const text = JSON.stringify(e);
  const g = groundingCheck(text.replace(/[{}"\[\]]/g, ' '), report);
  assert.equal(g.passed, true, JSON.stringify(g.ungrounded));
});

test('explain() without key falls back to rule-based', async () => {
  const e = await explain(report);
  assert.equal(e.provider, 'rule-based');
  assert.ok(e.content.headline.length > 10);
  assert.equal(e.grounding.passed, true, JSON.stringify(e.grounding));
});
