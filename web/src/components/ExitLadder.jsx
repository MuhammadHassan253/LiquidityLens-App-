import { useEffect, useMemo, useState } from 'react';
import { price, qty as fq, money } from '../lib/format.js';
import { tr } from '../lib/i18n.js';

// Same transform the engine applies (server/src/engine.js → transformBids).
function transform(bids, mid, spreadAbs, a) {
  const extra = ((a.spreadMultiplier - 1) * spreadAbs) / 2;
  const out = [];
  for (const [p, q] of bids) {
    const np = mid - (mid - p) * a.priceDistanceStretch - extra;
    if (np <= 0) break;
    out.push([np, q * a.depthMultiplier]);
  }
  return out;
}

// "Nice" axis ticks (1, 2, 2.5, 5 × 10^n steps) so labels read as round prices.
function niceTicks(lo, hi, count = 5) {
  const raw = (hi - lo) / (count - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  const ticks = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + step * 1e-9; t += step) ticks.push(Number(t.toPrecision(12)));
  return ticks;
}

const WIDE = { W: 860, H: 340, PAD: { l: 78, r: 24, t: 44, b: 46 }, ticks: 5 };
const PHONE = { W: 480, H: 340, PAD: { l: 66, r: 12, t: 50, b: 50 }, ticks: 4 };

function useCompact() {
  const q = '(max-width: 620px)';
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setCompact(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return compact;
}

export default function ExitLadder({ report, scenarioKey }) {
  const compact = useCompact();
  const { W, H, PAD, ticks } = compact ? PHONE : WIDE;
  const sc = report.scenarios.find((s) => s.key === scenarioKey) || report.scenarios[0];
  const { market, position, asset } = report;

  const g = useMemo(() => {
    const book = transform(report.bookExcerpt.bids, market.mid, market.spreadAbs, sc.assumptions);
    const q = position.quantity;
    const total = book.reduce((a, [, s]) => a + s, 0);
    const exhausted = total < q;
    const xMax = exhausted ? q * 1.12 : Math.min(total, Math.max(q * 1.6, q + total * 0.02));
    const steps = []; // [x0, x1, price]
    let cum = 0;
    for (const [p, s] of book) {
      if (cum >= xMax) break;
      steps.push([cum, Math.min(cum + s, xMax), p]);
      cum += s;
    }
    const lowestVisible = book.length ? book[book.length - 1][0] : market.bestBid;
    const beyondPrice = lowestVisible * 0.9; // engine: 10% below lowest visible bid
    if (exhausted) steps.push([cum, xMax, beyondPrice]);

    const prices = steps.map((s) => s[2]);
    const top = Math.max(position.displayedPrice, market.bestAsk) ;
    let yMin = Math.min(...prices);
    let yMax = top;
    const span = Math.max(yMax - yMin, top * 0.002);
    yMin -= span * 0.08;
    yMax += span * 0.1;

    const x = (v) => PAD.l + (v / xMax) * (W - PAD.l - PAD.r);
    const y = (v) => PAD.t + ((yMax - v) / (yMax - yMin)) * (H - PAD.t - PAD.b);

    // Step path across whole visible range
    let line = '';
    steps.forEach(([a, b, p], i) => {
      line += `${i === 0 ? 'M' : 'L'}${x(a).toFixed(1)},${y(p).toFixed(1)} L${x(b).toFixed(1)},${y(p).toFixed(1)} `;
    });

    // Areas only for the user's quantity
    const filled = [];
    for (const [a, b, p] of steps) {
      if (a >= q) break;
      filled.push([a, Math.min(b, q), p]);
    }
    let keep = `M${x(0)},${y(yMin)} `;
    const qEnd = filled.length ? filled[filled.length - 1][1] : 0;
    let cost = `M${x(0)},${y(position.displayedPrice)} L${x(qEnd).toFixed(1)},${y(position.displayedPrice)} `;
    filled.forEach(([a, b, p]) => {
      keep += `L${x(a).toFixed(1)},${y(p).toFixed(1)} L${x(b).toFixed(1)},${y(p).toFixed(1)} `;
    });
    keep += `L${x(Math.min(q, xMax))},${y(yMin)} Z`;
    [...filled].reverse().forEach(([a, b, p]) => {
      cost += `L${x(b).toFixed(1)},${y(p).toFixed(1)} L${x(a).toFixed(1)},${y(p).toFixed(1)} `;
    });
    cost += `L${x(0)},${y(position.displayedPrice)} Z`;

    const yTicks = niceTicks(yMin, yMax, ticks);
    const xTicks = niceTicks(0, xMax, ticks);
    return { x, y, line, keep, cost, yTicks, xTicks, xMax, exhausted, beyondPrice, q, yMin, total };
  }, [report, sc, market, position, W, H, PAD, ticks]);

  const imm = sc.immediate;
  const qLabelX = Math.min(g.x(g.q), W - PAD.r - 4);
  const anchorEnd = g.x(g.q) > W * 0.7;

  return (
    <figure className={`ladder ${compact ? 'compact' : ''}`} aria-label={`Order book ladder for ${sc.label}`}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" preserveAspectRatio="xMidYMid meet">
        <title>
          Selling {fq(position.quantity)} {asset.assetClass === 'stock' ? 'shares' : asset.base} immediately in the {sc.label.toLowerCase()} walks the bids down to {price(imm.worstFillPrice, asset.quote)}.
        </title>
        {g.yTicks.map((t, i) => (
          <g key={`y${i}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={g.y(t)} y2={g.y(t)} className="grid" />
            <text x={PAD.l - 10} y={g.y(t) + 4} className="tick" textAnchor="end">{price(t, asset.quote)}</text>
          </g>
        ))}
        {g.xTicks.map((t, i) => (
          <text key={`x${i}`} x={g.x(t)} y={H - PAD.b + 22} className="tick" textAnchor={i === 0 ? 'start' : g.x(t) > W - PAD.r - 30 ? 'end' : 'middle'}>
            {fq(t)}
          </text>
        ))}
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 6} className="axis-label" textAnchor="middle">
          Cumulative {asset.assetClass === 'stock' ? `${asset.base} shares` : asset.assetClass === 'commodity' ? asset.unit : asset.base} sold to buyers
        </text>

        <path d={g.keep} className="area-keep" />
        <path d={g.cost} className="area-cost" />
        <path d={g.line} className="book-line" />
        {g.exhausted && (
          <text x={W - PAD.r} y={g.y(g.beyondPrice) + 16} className="note-stress" textAnchor="end">Beyond the visible book, valued 10% lower</text>
        )}

        <line x1={PAD.l} x2={W - PAD.r} y1={g.y(position.displayedPrice)} y2={g.y(position.displayedPrice)} className="displayed-line" />
        <text x={anchorEnd ? PAD.l + 8 : W - PAD.r} y={g.y(position.displayedPrice) - 8} className="displayed-label" textAnchor={anchorEnd ? 'start' : 'end'}>
          {tr('Displayed price {p}', { p: price(position.displayedPrice, asset.quote) })}
        </text>

        <line x1={g.x(g.q)} x2={g.x(g.q)} y1={PAD.t - 22} y2={H - PAD.b} className="qty-line" />
        <text x={qLabelX + (anchorEnd ? -8 : 8)} y={PAD.t - 12} className="qty-label" textAnchor={anchorEnd ? 'end' : 'start'}>
          Your {fq(position.quantity)} {asset.assetClass === 'stock' ? 'shares' : asset.base}
        </text>
      </svg>
      <figcaption>
        <span className="legend-item"><span className="key key-keep" />{tr('What you keep: {v}', { v: money(imm.netProceeds, asset.quote) })}</span>
        <span className="legend-item"><span className="key key-cost" />{tr(position.feeBps ? 'Exit cost (impact + fees): {v}' : 'Exit cost (market impact): {v}', { v: money(imm.costAbs, asset.quote) })}</span>
        <span className="caption-note">
          {asset.depthModel?.type === 'sqrt-impact'
            ? `Immediate full sale in the ${sc.label.toLowerCase()}, worked within about 5 minutes. This order book is modeled from real volume and volatility; it fills down to ${price(imm.worstFillPrice, asset.quote)}.`
            : `Immediate full sale in the ${sc.label.toLowerCase()}. It fills across ${imm.levelsUsed} price level${imm.levelsUsed === 1 ? '' : 's'}, down to ${price(imm.worstFillPrice, asset.quote)}.`}
        </span>
      </figcaption>
    </figure>
  );
}
