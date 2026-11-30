import { pct } from '../lib/format.js';
import { tr } from '../lib/i18n.js';

// Exit cost if you sell now vs over 1h / 4h / 24h / 7d. Bars = normal market, dot = rough day.
export default function BestTimeChart({ report, onPick }) {
  const curve = report.horizonCurve;
  if (!curve) return null;
  const W = 440; const H = 280; const P = { l: 34, r: 8, t: 34, b: 62 };
  // Scale to the normal-day costs so they stay readable; rough-day dots above the top are pinned with their value.
  const max = Math.max(...curve.map((c) => c.normalCostPct), 0.02) * 1.45;
  const y = (v) => P.t + (1 - Math.max(0, v) / max) * (H - P.t - P.b);
  const colW = (W - P.l - P.r) / curve.length;
  const bw = colW * 0.56;
  const cx = (i) => P.l + colW * i + colW / 2;
  const best = report.horizonCurveCheapest;
  const current = report.position.horizon.key;
  const ticks = [0, max / 2, max].map((t) => Number(t.toPrecision(2)));

  return (
    <section className="best-time" aria-labelledby="bt-h">
      <div className="panel-head">
        <h2 id="bt-h">{tr('Best time to sell')}</h2>
        <span className="legend-mini"><i className="lg-bar" />{tr('Normal day')} <i className="lg-dot" />{tr('Rough day')}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Exit cost by timing. Cheapest: ${curve.find((c) => c.key === best)?.label}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="bt-grid" />
            <text x={P.l - 6} y={y(t) + 4} textAnchor="end" className="bt-tick">{t}%</text>
          </g>
        ))}
        {curve.map((c, i) => {
          const isBest = c.key === best;
          const bad = c.feasibility === 'UNREALISTIC';
          return (
            <g key={c.key} className={`bt-col ${isBest ? 'best' : ''} ${bad ? 'bad' : ''} ${c.key === current ? 'current' : ''}`}
              onClick={() => onPick?.(c.key)} role="button" tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onPick?.(c.key); }}
              aria-label={`${c.label}: ${pct(c.normalCostPct)} cost`}>
              <rect x={cx(i) - colW / 2 + 3} y={P.t - 18} width={colW - 6} height={H - P.t - P.b + 18 + 40} rx="10" className="bt-hit" />
              <rect x={cx(i) - bw / 2} y={y(c.normalCostPct)} width={bw} height={Math.max(2, y(0) - y(c.normalCostPct))} rx="5" className="bt-bar" />
              {c.stressedCostPct > max ? (
                <g>
                  <path d={`M${cx(i) - 6},${P.t - 4} L${cx(i)},${P.t - 12} L${cx(i) + 6},${P.t - 4} Z`} className="bt-dot" />
                  <text x={cx(i)} y={P.t - 16} textAnchor="middle" className="bt-off">{pct(c.stressedCostPct, 0)}</text>
                </g>
              ) : (
                <circle cx={cx(i)} cy={y(c.stressedCostPct)} r="5.5" className="bt-dot" />
              )}
              <text x={cx(i)} y={y(c.normalCostPct) - 8} textAnchor="middle" className="bt-val">{pct(c.normalCostPct, c.normalCostPct < 1 ? 2 : 1)}</text>
              <text x={cx(i)} y={H - P.b + 20} textAnchor="middle" className="bt-label">{tr(c.label)}</text>
              <text x={cx(i)} y={H - P.b + 38} textAnchor="middle" className="bt-sub">
                {bad ? tr('Too fast') : isBest ? tr('Cheapest') : tr('±{v} swing', { v: pct(c.priceRisk1SigmaPct, 1) })}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="hint">{tr('Waiting usually lowers the selling cost, but the price can move more while you wait (the ± swing). Tap a timing to recalculate.')}</p>
    </section>
  );
}
