// LiquidityLens analysis pipeline = Agent 1 (Liquidity Analyst) + Agent 2 (Stress Scenario Agent).
// Fully deterministic and transparent: every number in a report can be recomputed from the
// snapshot + the assumptions listed here. AI (Agent 3) only interprets these results.

export const METHODOLOGY_VERSION = '1.0.0';

export const HORIZONS = {
  now: { key: 'now', label: 'Immediately (single market order)', hours: 0 },
  '1h': { key: '1h', label: 'Within 1 hour', hours: 1 },
  '4h': { key: '4h', label: 'Within 4 hours', hours: 4 },
  '24h': { key: '24h', label: 'Within 24 hours', hours: 24 },
  '7d': { key: '7d', label: 'Within 7 days', hours: 168 },
};

// Explicit, defensible scenario assumptions (shown in the UI and stored in the report).
export const SCENARIOS = [
  {
    key: 'normal',
    label: 'Normal market',
    description: 'Current order book, spread and volume as observed.',
    assumptions: { depthMultiplier: 1, spreadMultiplier: 1, priceDistanceStretch: 1, volumeMultiplier: 1, volatilityMultiplier: 1 },
  },
  {
    key: 'volatile',
    label: 'High-volatility market',
    description:
      'Market makers widen quotes and pull size: spread ×2.5, resting bid size −40%, bids sit 25% further from mid, volatility ×2. Volume tends to rise (+30%).',
    assumptions: { depthMultiplier: 0.6, spreadMultiplier: 2.5, priceDistanceStretch: 1.25, volumeMultiplier: 1.3, volatilityMultiplier: 2 },
  },
  {
    key: 'stressed',
    label: 'Low-liquidity / stressed market',
    description:
      'Buyers step away: spread ×4, resting bid size −70%, bids sit 50% further from mid, volume −60%, volatility ×1.5. A full exit near the displayed price may not be possible.',
    assumptions: { depthMultiplier: 0.3, spreadMultiplier: 4, priceDistanceStretch: 1.5, volumeMultiplier: 0.4, volatilityMultiplier: 1.5 },
  },
];

export const EXECUTION_ASSUMPTIONS = {
  sliceMinutes: 15, // horizon exits are split into one child order every 15 minutes
  bookRefillsBetweenSlices: true, // the book is assumed to recover to its scenario shape between slices
  maxComfortableParticipationPct: 10, // ≤10% of expected volume: feasible
  maxStrainedParticipationPct: 25, // 10–25%: strained; >25%: unrealistic
  beyondVisibleDepthDiscountPct: 10, // units the visible book cannot absorb are valued 10% below the lowest visible bid
  // Square-root market-impact law (Almgren et al.; Tóth et al.): impact ≈ Y · σ_daily · √(Q / daily volume).
  // Captures the price pressure of persistent selling that a refilling book hides. Y = 1 is the conservative end.
  sqrtImpactCoefficientY: 1,
};

// ---------- helpers ----------

const r = (x, sig = 6) => {
  if (!Number.isFinite(x)) return null;
  if (x === 0) return 0;
  return Number(x.toPrecision(sig));
};
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function std(arr) {
  if (arr.length < 2) return 0;
  const m = arr.reduce((a, b) => a + b, 0) / arr.length;
  return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
}

/** Sum of quote value of bids within pct of mid. */
function depthWithin(bids, mid, pct) {
  const floor = mid * (1 - pct / 100);
  let v = 0;
  for (const [p, q] of bids) {
    if (p < floor) break;
    v += p * q;
  }
  return v;
}

/** Apply a scenario's assumptions to the bid side of the book. */
export function transformBids(bids, mid, spreadAbs, a) {
  const extraHalfSpread = ((a.spreadMultiplier - 1) * spreadAbs) / 2;
  const out = [];
  for (const [p, q] of bids) {
    const price = mid - (mid - p) * a.priceDistanceStretch - extraHalfSpread;
    if (price <= 0) break;
    out.push([price, q * a.depthMultiplier]);
  }
  return out;
}

/** Walk the bid book with a market sell of `qty`. */
export function walkBook(bids, qty) {
  let remaining = qty;
  let proceeds = 0;
  let levelsUsed = 0;
  let worstPrice = bids.length ? bids[0][0] : 0;
  for (const [p, q] of bids) {
    if (remaining <= 0) break;
    const take = Math.min(q, remaining);
    proceeds += take * p;
    remaining -= take;
    levelsUsed += 1;
    worstPrice = p;
  }
  const filled = qty - remaining;
  let unfilledValue = 0;
  if (remaining > 1e-12) {
    const lowest = bids.length ? bids[bids.length - 1][0] : 0;
    unfilledValue = remaining * lowest * (1 - EXECUTION_ASSUMPTIONS.beyondVisibleDepthDiscountPct / 100);
  }
  return {
    filledQty: filled,
    unfilledQty: remaining > 1e-12 ? remaining : 0,
    filledProceeds: proceeds,
    proceeds: proceeds + unfilledValue,
    avgPrice: filled > 0 ? proceeds / filled : 0,
    worstPrice,
    levelsUsed,
    bookExhausted: remaining > 1e-12,
  };
}

/** Log-scaled 0–100 sub-score: 100 at/below `good`, 0 at/above `bad`. */
function subScore(x, good, bad) {
  if (!Number.isFinite(x)) return 0;
  if (x <= good) return 100;
  if (x >= bad) return 0;
  return clamp((100 * (Math.log(bad) - Math.log(x))) / (Math.log(bad) - Math.log(good)), 0, 100);
}

export function classify(score) {
  if (score >= 75) return 'LOW';
  if (score >= 50) return 'MODERATE';
  if (score >= 25) return 'HIGH';
  return 'SEVERE';
}

/**
 * Bid levels covering 4× the position (enough for the stressed scenario's −70% depth),
 * merged to at most 240 points (VWAP price, summed size) so the report stays small.
 */
function buildLadder(bids, asks, quantity) {
  const take = [];
  let cum = 0;
  for (const lvl of bids) {
    take.push(lvl);
    cum += lvl[1];
    if (cum >= quantity * 4) break;
  }
  const maxPts = 240;
  const group = Math.max(1, Math.ceil(take.length / maxPts));
  const merged = [];
  for (let i = 0; i < take.length; i += group) {
    const chunk = take.slice(i, i + group);
    const q = chunk.reduce((a, [, x]) => a + x, 0);
    const v = chunk.reduce((a, [p, x]) => a + p * x, 0);
    merged.push([r(v / q), r(q)]);
  }
  return {
    bids: merged,
    asks: asks.slice(0, 20).map(([p, q]) => [r(p), r(q)]),
    coversAllVisibleBids: take.length === bids.length,
    mergedLevelsPerPoint: group,
  };
}

function newReportId() {
  const d = new Date();
  const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0');
  return `LL-${ymd}-${rand}`;
}

// ---------- main pipeline ----------

export function analyze(snapshot, input, opts = {}) {
  const quantity = Number(input.quantity);
  if (!(quantity > 0)) {
    const e = new Error('Quantity must be a positive number.');
    e.status = 400;
    throw e;
  }
  const horizon = HORIZONS[input.horizon] || HORIZONS.now;
  const feeBps = clamp(Number(input.feeBps) || 0, 0, 500);
  const fee = feeBps / 10000;

  // ---- Agent 1: Liquidity Analyst ----
  const { bids, asks } = snapshot;
  const bestBid = bids[0][0];
  const bestAsk = asks[0][0];
  const mid = (bestBid + bestAsk) / 2;
  const spreadAbs = bestAsk - bestBid;
  const spreadBps = (spreadAbs / mid) * 10000;
  const displayedPrice = snapshot.lastPrice > 0 ? snapshot.lastPrice : mid;
  const displayedValue = quantity * displayedPrice;

  const logRets = [];
  for (let i = 1; i < snapshot.closes.length; i++) {
    if (snapshot.closes[i] > 0 && snapshot.closes[i - 1] > 0) logRets.push(Math.log(snapshot.closes[i] / snapshot.closes[i - 1]));
  }
  // Crypto/demo: hourly closes (24 per day). Stocks: daily closes. Hourly vol is calendar-time based.
  const returnsPerDay = snapshot.returnsPerDay || 24;
  const dailyVol = std(logRets) * Math.sqrt(returnsPerDay);
  const hourlyVol = dailyVol / Math.sqrt(24);
  const dailyVolPct = dailyVol * 100;
  const tradingDaysPerYear = snapshot.tradingDaysPerYear || 365;

  const depth = {
    within0_5Pct: depthWithin(bids, mid, 0.5),
    within1Pct: depthWithin(bids, mid, 1),
    within2Pct: depthWithin(bids, mid, 2),
    within5Pct: depthWithin(bids, mid, 5),
    visibleTotal: bids.reduce((a, [p, q]) => a + p * q, 0),
    visibleTotalBase: bids.reduce((a, [, q]) => a + q, 0),
    visibleRangePct: ((mid - bids[bids.length - 1][0]) / mid) * 100,
    levels: bids.length,
  };

  const pctOfDailyVolume = snapshot.volume24hBase > 0 ? (quantity / snapshot.volume24hBase) * 100 : Infinity;
  const positionToDepth2 = depth.within2Pct > 0 ? displayedValue / depth.within2Pct : Infinity;

  // ---- Agent 2: Stress Scenario Agent ----
  const scenarios = SCENARIOS.map((s) => {
    const a = s.assumptions;
    const book = transformBids(bids, mid, spreadAbs, a);

    const imm = walkBook(book, quantity);
    const immNet = imm.proceeds * (1 - fee);

    let horizonResult = null;
    if (horizon.hours > 0) {
      const slices = Math.max(1, Math.round((horizon.hours * 60) / EXECUTION_ASSUMPTIONS.sliceMinutes));
      const sliceQty = quantity / slices;
      const sliceWalk = walkBook(book, sliceQty);
      const expectedVolume = snapshot.volume24hBase * a.volumeMultiplier * (horizon.hours / 24);
      const participationPct = expectedVolume > 0 ? (quantity / expectedVolume) * 100 : Infinity;
      const feasibility =
        participationPct <= EXECUTION_ASSUMPTIONS.maxComfortableParticipationPct
          ? 'FEASIBLE'
          : participationPct <= EXECUTION_ASSUMPTIONS.maxStrainedParticipationPct
            ? 'STRAINED'
            : 'UNREALISTIC';
      const sliceBookCost = Math.max(0, quantity * displayedPrice - sliceWalk.proceeds * slices);
      const scenarioDailyVol = hourlyVol * Math.sqrt(24) * a.volatilityMultiplier;
      const scenarioDailyVolume = snapshot.volume24hBase * a.volumeMultiplier;
      const sqrtImpactPct =
        scenarioDailyVolume > 0
          ? EXECUTION_ASSUMPTIONS.sqrtImpactCoefficientY * scenarioDailyVol * Math.sqrt(quantity / scenarioDailyVolume) * 100
          : 100;
      const sqrtImpactCost = Math.min(displayedValue, (displayedValue * sqrtImpactPct) / 100);
      let gross = Math.max(0, displayedValue - sliceBookCost - sqrtImpactCost);
      // If the horizon would need >25% of expected volume, slicing is not credible: the seller is
      // effectively forced to sell aggressively, so use the (worse) immediate book-walk estimate.
      const fallbackToImmediate = participationPct > EXECUTION_ASSUMPTIONS.maxStrainedParticipationPct && imm.proceeds < gross;
      if (fallbackToImmediate) gross = imm.proceeds;
      horizonResult = {
        fallbackToImmediate,
        sliceBookCostAbs: r2(sliceBookCost),
        sqrtImpactPct: r(sqrtImpactPct, 4),
        sqrtImpactAbs: r2(sqrtImpactCost),
        slices,
        sliceQty: r(sliceQty),
        expectedVolumeBase: r(expectedVolume),
        participationPct: r(participationPct, 4),
        feasibility,
        sliceBookExhausted: sliceWalk.bookExhausted,
        netProceeds: r2(gross * (1 - fee)),
        costAbs: r2(displayedValue - gross * (1 - fee)),
        costPct: r(((displayedValue - gross * (1 - fee)) / displayedValue) * 100, 4),
      };
    }

    const horizonSigma = hourlyVol * a.volatilityMultiplier * Math.sqrt(Math.max(horizon.hours, 1));
    const headline = horizonResult
      ? { basis: 'horizon', netProceeds: horizonResult.netProceeds, costAbs: horizonResult.costAbs, costPct: horizonResult.costPct }
      : {
          basis: 'immediate',
          netProceeds: r2(immNet),
          costAbs: r2(displayedValue - immNet),
          costPct: r(((displayedValue - immNet) / displayedValue) * 100, 4),
        };

    return {
      key: s.key,
      label: s.label,
      description: s.description,
      assumptions: a,
      scenarioSpreadBps: r(spreadBps * a.spreadMultiplier, 4),
      scenarioDepthWithin2Pct: r2(depthWithin(book, mid, 2)),
      immediate: {
        netProceeds: r2(immNet),
        grossProceeds: r2(imm.proceeds),
        costAbs: r2(displayedValue - immNet),
        costPct: r(((displayedValue - immNet) / displayedValue) * 100, 4),
        avgFillPrice: r(imm.avgPrice),
        worstFillPrice: r(imm.worstPrice),
        levelsUsed: imm.levelsUsed,
        bookExhausted: imm.bookExhausted,
        unfilledQty: r(imm.unfilledQty),
      },
      horizon: horizonResult,
      headline,
      priceRisk1Sigma: {
        // Not a cost: the typical (1σ) price move while exiting over the horizon.
        pct: r(horizonSigma * 100, 4),
        abs: r2(displayedValue * horizonSigma),
      },
    };
  });

  const byKey = Object.fromEntries(scenarios.map((s) => [s.key, s]));

  // ---- Liquidity score (position-relative, 0 = worst, 100 = best) ----
  const components = [
    { key: 'impact', label: 'Market impact (normal, chosen horizon)', weight: 30, value: byKey.normal.headline.costPct, unit: '% cost', good: 0.1, bad: 5 },
    { key: 'stress', label: 'Stress resilience (stressed cost)', weight: 15, value: byKey.stressed.headline.costPct, unit: '% cost', good: 0.5, bad: 15 },
    { key: 'depth', label: 'Position vs bid depth within 2%', weight: 15, value: r(positionToDepth2, 4), unit: '× depth', good: 0.05, bad: 1 },
    { key: 'volume', label: 'Position vs 24h volume', weight: 15, value: r(pctOfDailyVolume, 4), unit: '% of volume', good: 0.1, bad: 10 },
    { key: 'spread', label: 'Bid–ask spread', weight: 10, value: r(spreadBps, 4), unit: 'bps', good: 2, bad: 100 },
    { key: 'volatility', label: 'Daily volatility', weight: 15, value: r(dailyVolPct, 4), unit: '%', good: 2, bad: 12 },
  ].map((c) => ({ ...c, score: r(subScore(Math.max(c.value ?? Infinity, 0), c.good, c.bad), 4) }));
  const scoreValue = r(components.reduce((a, c) => a + (c.score * c.weight) / 100, 0), 4);

  // ---- Flags ----
  const flags = [];
  const flag = (code, severity, message, value, threshold) => flags.push({ code, severity, message, value: r(value, 4), threshold });
  if (spreadBps > 100) flag('WIDE_SPREAD', 'critical', 'Bid–ask spread is very wide; every sale starts well below the displayed price.', spreadBps, '>100 bps');
  else if (spreadBps > 30) flag('WIDE_SPREAD', 'warning', 'Bid–ask spread is wide relative to liquid markets.', spreadBps, '>30 bps');
  if (positionToDepth2 > 1) flag('THIN_DEPTH', 'critical', 'Position is larger than all bids within 2% of mid; selling at once must eat deeper, cheaper bids.', positionToDepth2, '>1× depth within 2%');
  else if (positionToDepth2 > 0.5) flag('THIN_DEPTH', 'warning', 'Position uses more than half of the bid depth within 2% of mid.', positionToDepth2, '>0.5× depth within 2%');
  if (pctOfDailyVolume > 5) flag('LARGE_VS_VOLUME', 'critical', 'Position is a large share of a full day of trading.', pctOfDailyVolume, '>5% of 24h volume');
  else if (pctOfDailyVolume > 1) flag('LARGE_VS_VOLUME', 'warning', 'Position is a noticeable share of daily trading volume.', pctOfDailyVolume, '>1% of 24h volume');
  if (dailyVolPct > 10) flag('HIGH_VOLATILITY', 'critical', 'Price swings are large; the value can move substantially while exiting.', dailyVolPct, '>10% daily');
  else if (dailyVolPct > 5) flag('HIGH_VOLATILITY', 'warning', 'Price volatility is elevated.', dailyVolPct, '>5% daily');
  const nCost = byKey.normal.headline.costPct;
  if (nCost > 3) flag('HIGH_IMPACT', 'critical', 'Even in normal conditions the modeled exit cost is high.', nCost, '>3% cost');
  else if (nCost > 1) flag('HIGH_IMPACT', 'warning', 'Modeled exit cost in normal conditions is above 1%.', nCost, '>1% cost');
  const exhausted = scenarios.filter((s) => s.immediate.bookExhausted).map((s) => s.label);
  if (exhausted.length) flag('BOOK_EXHAUSTED', 'critical', `Visible order book cannot absorb an immediate full sale in: ${exhausted.join(', ')}.`, exhausted.length, 'any scenario');
  if (byKey.normal.horizon) {
    const p = byKey.normal.horizon.participationPct;
    if (p > EXECUTION_ASSUMPTIONS.maxStrainedParticipationPct) flag('HORIZON_TOO_SHORT', 'critical', 'Exiting within this horizon would require an unrealistic share of expected trading volume.', p, '>25% participation');
    else if (p > EXECUTION_ASSUMPTIONS.maxComfortableParticipationPct) flag('HORIZON_TOO_SHORT', 'warning', 'Exiting within this horizon would be a large share of expected volume.', p, '>10% participation');
  }
  if (byKey.stressed.headline.costPct > 10) flag('STRESS_FULL_EXIT_UNLIKELY', 'critical', 'In a stressed market a full exit near the displayed price may not be possible.', byKey.stressed.headline.costPct, '>10% stressed cost');

  const report = {
    schema: 'liquiditylens.report/v1',
    id: newReportId(),
    createdAt: new Date().toISOString(),
    asset: {
      symbol: snapshot.symbol,
      base: snapshot.base,
      quote: snapshot.quote,
      assetClass: snapshot.assetClass || 'crypto',
      unit: snapshot.unit || null,
      contractSize: snapshot.contractSize || null,
      name: snapshot.name || null,
      source: snapshot.source,
      sourceLabel: snapshot.sourceLabel,
      depthModel: snapshot.depthModel
        ? { ...snapshot.depthModel, dailyVolPct: r(snapshot.depthModel.dailyVolPct, 4), adv: r(snapshot.depthModel.adv) }
        : { type: 'observed-order-book' },
      dataTimestamp: snapshot.fetchedAt,
    },
    position: {
      quantity: r(quantity),
      displayedPrice: r(displayedPrice),
      displayedValue: r2(displayedValue),
      horizon,
      feeBps,
    },
    market: {
      lastPrice: r(snapshot.lastPrice),
      bestBid: r(bestBid),
      bestAsk: r(bestAsk),
      mid: r(mid),
      spreadAbs: r(spreadAbs),
      spreadBps: r(spreadBps, 4),
      volume24hBase: r(snapshot.volume24hBase),
      volume24hQuote: r2(snapshot.volume24hQuote),
      volumeBasis: snapshot.volumeBasis || '24h volume',
      priceChangePct24h: r(snapshot.priceChangePct24h, 4),
      high24h: r(snapshot.high24h),
      low24h: r(snapshot.low24h),
      trades24h: snapshot.trades24h,
      volatility: {
        hourlyPct: r(hourlyVol * 100, 4),
        dailyPct: r(dailyVolPct, 4),
        annualizedPct: r(dailyVol * Math.sqrt(tradingDaysPerYear) * 100, 4),
        sampleReturns: logRets.length,
        returnInterval: returnsPerDay === 1 ? 'daily' : 'hourly',
      },
      depth: {
        within0_5Pct: r2(depth.within0_5Pct),
        within1Pct: r2(depth.within1Pct),
        within2Pct: r2(depth.within2Pct),
        within5Pct: r2(depth.within5Pct),
        visibleTotal: r2(depth.visibleTotal),
        visibleTotalBase: r(depth.visibleTotalBase),
        visibleRangePct: r(depth.visibleRangePct, 4),
        levels: depth.levels,
      },
    },
    positionMetrics: {
      pctOfDailyVolume: r(pctOfDailyVolume, 4),
      positionToDepth2Pct: r(positionToDepth2, 4),
      displayedValueVsVisibleDepthPct: r((displayedValue / depth.visibleTotal) * 100, 4),
    },
    scenarios,
    score: { value: scoreValue, class: classify(scoreValue), components },
    flags,
    methodology: {
      version: METHODOLOGY_VERSION,
      executionAssumptions: EXECUTION_ASSUMPTIONS,
      notes: [
        'Displayed value = quantity × last traded price.',
        'Immediate exit walks the bid side of the visible order book level by level (market impact).',
        'Scenarios transform the observed bid book: sizes × depthMultiplier; distance from mid × priceDistanceStretch; extra half-spread subtracted.',
        'Horizon exits split the position into one child order per 15 minutes; the book is assumed to refill between slices, so participation (share of expected volume) is reported to show when that assumption breaks down.',
        'Horizon cost = slice-by-slice book cost + square-root market impact (Y · σ_daily · √(quantity / daily volume), Y = 1), so slow selling still pays for the price pressure it creates.',
        'If a horizon needs more than 25% of expected volume, the slow-exit estimate is not credible and the immediate (full book-walk) estimate is used instead.',
        snapshot.returnsPerDay === 1
          ? 'Volatility = standard deviation of daily log returns over the last 60 sessions.'
          : 'Volatility = standard deviation of hourly log returns over the last 7 days, scaled by √24 for daily.',
        ...(snapshot.assetClass === 'commodity'
          ? [
              `Commodities: front-month futures (contract = ${snapshot.contractSize} ${snapshot.unit}). Quantity is in ${snapshot.unit}; exchange volume (contracts) is converted to ${snapshot.unit}. The order book is modeled with the square-root law from real volume and volatility; quotes are delayed about 10 minutes. A real sale would trade whole contracts.`,
            ]
          : []),
        ...(snapshot.assetClass === 'stock'
          ? [
              'US stocks: no free source publishes the full order book, so the bid ladder is modeled from the real best bid, 20-session average volume and volatility with the square-root law, assuming an immediate sale is worked within about 5 minutes (average discount ≈ σ_daily · √(quantity / (ADV × 5/390))).',
              'For stocks, "24h volume" means the 20-session average daily volume.',
            ]
          : []),
        'Price risk (1σ) is the typical price move during the exit window — shown as uncertainty, not included in cost.',
        'Fees are excluded unless a fee (bps) is entered.',
      ],
    },
    // Order-book ladder for the Exit Ladder chart — part of the hashed report.
    bookExcerpt: buildLadder(bids, asks, quantity),
    explanation: null,
    disclaimer:
      'Educational risk estimate based on a point-in-time order-book snapshot and stated assumptions. Not investment advice, not a price prediction, and not a guarantee of execution prices.',
  };

  // ---- 7-day price line for the sparkline (hashed with the report) ----
  const closes = snapshot.closes.filter((c) => c > 0);
  const step = Math.max(1, Math.ceil(closes.length / 48));
  const spark = [];
  for (let i = 0; i < closes.length; i += step) spark.push(r(closes[i]));
  if (closes.length && spark[spark.length - 1] !== r(closes[closes.length - 1])) spark.push(r(closes[closes.length - 1]));
  report.market.sparkline = { points: spark, interval: returnsPerDay === 1 ? 'daily' : 'hourly', span: returnsPerDay === 1 ? `${closes.length} sessions` : `${closes.length} hours` };

  // ---- Profit or loss versus what the user paid (optional) ----
  const buyPrice = Number(input.buyPrice);
  if (buyPrice > 0) {
    const costBasis = quantity * buyPrice;
    const pnlFor = (netProceeds) => ({ pnlAbs: r2(netProceeds - costBasis), pnlPct: r(((netProceeds - costBasis) / costBasis) * 100, 4) });
    const n = byKey.normal.headline;
    const paper = displayedValue - costBasis;
    const real = n.netProceeds - costBasis;
    // Market price at which selling (with the same % exit cost) just returns what you paid.
    const keepShare = n.netProceeds / displayedValue;
    report.position.buyPrice = r(buyPrice);
    report.pnl = {
      costBasis: r2(costBasis),
      paper: { pnlAbs: r2(paper), pnlPct: r((paper / costBasis) * 100, 4) },
      byScenario: Object.fromEntries(scenarios.map((s) => [s.key, pnlFor(s.headline.netProceeds)])),
      exitCostAbs: n.costAbs,
      breakEvenPrice: keepShare > 0 ? r(buyPrice / keepShare) : null,
      profitTurnsToLoss: paper > 0 && real < 0,
      lossDeepens: paper < 0,
    };
  }

  // ---- Best time to sell: same position, every horizon (normal + stressed cost, price risk) ----
  if (opts.withCurve !== false) {
    report.horizonCurve = Object.values(HORIZONS).map((h) => {
      const alt = h.key === horizon.key ? report : analyze(snapshot, { ...input, horizon: h.key, buyPrice: undefined }, { withCurve: false });
      const an = alt.scenarios.find((s) => s.key === 'normal');
      const as = alt.scenarios.find((s) => s.key === 'stressed');
      return {
        key: h.key,
        label: h.key === 'now' ? 'Now' : h.label.replace('Within ', ''),
        hours: h.hours,
        normalCostPct: an.headline.costPct,
        stressedCostPct: as.headline.costPct,
        priceRisk1SigmaPct: an.priceRisk1Sigma.pct,
        feasibility: an.horizon ? an.horizon.feasibility : 'FEASIBLE',
        fallbackToImmediate: Boolean(an.horizon?.fallbackToImmediate),
      };
    });
    const ok = report.horizonCurve.filter((c) => c.feasibility !== 'UNREALISTIC');
    const cheapest = (ok.length ? ok : report.horizonCurve).reduce((a, b) => (b.normalCostPct < a.normalCostPct - 1e-9 ? b : a));
    report.horizonCurveCheapest = cheapest.key;
  }
  return report;
}
