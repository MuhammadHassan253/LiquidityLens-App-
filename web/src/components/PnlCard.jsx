import { money, pct, price, lossMoney } from '../lib/format.js';
import { tr } from '../lib/i18n.js';

// Waterfall: what you paid → value on screen → minus exit cost → what you'd receive.
export default function PnlCard({ report }) {
  const { pnl, position, asset } = report;
  if (!pnl) return null;
  const q = asset.quote;
  const n = report.scenarios.find((s) => s.key === 'normal').headline;
  const paid = pnl.costBasis;
  const screen = position.displayedValue;
  const receive = n.netProceeds;
  const real = pnl.byScenario.normal;
  const up = (v) => v >= 0;

  // Zoomed scale so small differences are visible; bars start at the axis floor.
  const vals = [paid, screen, receive];
  const hi = Math.max(...vals);
  const lo = Math.min(...vals);
  const pad = Math.max((hi - lo) * 0.6, hi * 0.004);
  const yMin = Math.max(0, lo - pad);
  const yMax = hi + pad * 0.35;
  const W = 560; const H = 230; const P = { l: 12, r: 12, t: 26, b: 40 };
  const y = (v) => P.t + ((yMax - v) / (yMax - yMin)) * (H - P.t - P.b);
  const colW = (W - P.l - P.r) / 4;
  const bw = colW * 0.56;
  const cx = (i) => P.l + colW * i + colW / 2;
  const cols = [
    { label: tr('You paid'), top: paid, bottom: yMin, cls: 'wf-paid', text: money(paid, q) },
    { label: tr('On screen'), top: screen, bottom: yMin, cls: 'wf-screen', text: money(screen, q) },
    { label: tr('Exit cost'), top: screen, bottom: receive, cls: 'wf-cost', text: lossMoney(n.costAbs, q) },
    { label: tr('You receive'), top: receive, bottom: yMin, cls: up(real.pnlAbs) ? 'wf-gain' : 'wf-loss', text: money(receive, q) },
  ];

  return (
    <section className="pnl-card" aria-labelledby="pnl-h">
      <div className="panel-head">
        <h2 id="pnl-h">{tr('Your profit or loss')}</h2>
        <span className="provider">{tr('Bought at {p}', { p: price(position.buyPrice, q) })}</span>
      </div>

      <div className="pnl-flow">
        <div className={`pnl-pill ${up(pnl.paper.pnlAbs) ? 'gain' : 'loss'}`}>
          <span>{tr('On screen')}</span>
          <strong>{up(pnl.paper.pnlAbs) ? '+' : '−'}{money(Math.abs(pnl.paper.pnlAbs), q)}</strong>
          <em>{up(pnl.paper.pnlAbs) ? '+' : ''}{pct(pnl.paper.pnlPct)}</em>
        </div>
        <svg className="pnl-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <div className={`pnl-pill big ${up(real.pnlAbs) ? 'gain' : 'loss'}`}>
          <span>{tr('If you sell now')}</span>
          <strong>{up(real.pnlAbs) ? '+' : '−'}{money(Math.abs(real.pnlAbs), q)}</strong>
          <em>{up(real.pnlAbs) ? '+' : ''}{pct(real.pnlPct)}</em>
        </div>
      </div>

      {pnl.profitTurnsToLoss && <p className="pnl-alert">{tr('Selling now would turn your profit into a loss.')}</p>}

      <svg className="waterfall" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Paid ${money(paid, q)}, worth ${money(screen, q)} on screen, ${money(n.costAbs, q)} exit cost, receive ${money(receive, q)}`}>
        <line x1={P.l} x2={W - P.r} y1={y(paid)} y2={y(paid)} className="wf-breakeven" />
        <text x={W - P.r} y={y(paid) - 6} textAnchor="end" className="wf-note">{tr('What you paid')}</text>
        {cols.map((c, i) => (
          <g key={c.label}>
            <rect x={cx(i) - bw / 2} y={y(c.top)} width={bw} height={Math.max(2, y(c.bottom) - y(c.top))} rx="6" className={c.cls} />
            <text x={cx(i)} y={y(c.top) - 7} textAnchor="middle" className="wf-val">{c.text}</text>
            <text x={cx(i)} y={H - 14} textAnchor="middle" className="wf-label">{c.label}</text>
            {(i === 1 || i === 2) && <line x1={cx(i) + bw / 2} x2={cx(i + 1) - bw / 2} y1={y(i === 1 ? screen : receive)} y2={y(i === 1 ? screen : receive)} className="wf-link" />}
          </g>
        ))}
      </svg>

      <dl className="pnl-facts">
        <div><dt>{tr('Break-even market price')}</dt><dd>{price(pnl.breakEvenPrice, q)}</dd></div>
        <div><dt>{tr('Price now')}</dt><dd>{price(position.displayedPrice, q)}</dd></div>
        <div><dt>{tr('On a rough day')}</dt><dd className={up(pnl.byScenario.stressed.pnlAbs) ? 'tone-keep' : 'tone-stress'}>{up(pnl.byScenario.stressed.pnlAbs) ? '+' : '−'}{money(Math.abs(pnl.byScenario.stressed.pnlAbs), q)}</dd></div>
      </dl>
    </section>
  );
}
