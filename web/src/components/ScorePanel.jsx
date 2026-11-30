import { RISK_COPY } from '../lib/format.js';
import { tr } from '../lib/i18n.js';

const SHORT = {
  impact: 'Selling cost',
  stress: 'Rough-day cost',
  depth: 'Buyers nearby',
  volume: 'Size vs volume',
  spread: 'Bid–ask spread',
  volatility: 'Price swings',
};
const TONE = { LOW: 'keep', MODERATE: 'caution', HIGH: 'cost', SEVERE: 'stress' };

function fmt(c) {
  const v = Number(c.value);
  if (!Number.isFinite(v)) return '—';
  if (c.unit === 'bps') return `${v.toFixed(1)} bps`;
  if (c.unit === '× depth') return `${v.toFixed(2)}×`;
  return `${v.toFixed(2)}%`;
}

export default function ScorePanel({ report }) {
  const { score, flags } = report;
  const R = 54;
  const C = 2 * Math.PI * R;
  const tone = TONE[score.class];
  const crit = flags.filter((f) => f.severity === 'critical');
  const warn = flags.filter((f) => f.severity !== 'critical');

  return (
    <section className="score-panel" aria-labelledby="score-h">
      <h2 id="score-h">{tr('Our assessment')}</h2>
      <div className="score-top">
        <svg className="ring" viewBox="0 0 140 140" role="img" aria-label={`Liquidity score ${score.value.toFixed(0)} out of 100, ${RISK_COPY[score.class].label}`}>
          <circle cx="70" cy="70" r={R} className="ring-track" />
          <circle cx="70" cy="70" r={R} className={`ring-fill ring-${tone}`} strokeDasharray={`${(score.value / 100) * C} ${C}`} transform="rotate(-90 70 70)" />
          <text x="70" y="68" textAnchor="middle" className="ring-num">{Math.round(score.value)}</text>
          <text x="70" y="90" textAnchor="middle" className="ring-of">{tr('out of 100')}</text>
        </svg>
        <div className="score-words">
          <span className={`badge badge-${score.class}`}>{tr(RISK_COPY[score.class].label)}</span>
          <p>{tr('Higher is easier to sell. Six things decide it:')}</p>
        </div>
      </div>

      <ul className="factors">
        {score.components.map((c) => (
          <li key={c.key}>
            <span className="f-name">{tr(SHORT[c.key] || c.label)}</span>
            <span className="f-track"><span className={`f-bar ${c.score >= 66 ? 'good' : c.score >= 33 ? 'mid' : 'bad'}`} style={{ width: `${Math.max(3, c.score)}%` }} /></span>
            <span className="f-val">{fmt(c)}</span>
          </li>
        ))}
      </ul>

      {flags.length === 0 ? (
        <p className="ok-text">{tr('Nothing worrying for a holding of this size.')}</p>
      ) : (
        <details className="flag-box">
          <summary>
            {crit.length > 0 && <span className="chip-n crit">{crit.length} critical</span>}
            {warn.length > 0 && <span className="chip-n warn">{warn.length} warning{warn.length > 1 ? 's' : ''}</span>}
            <span className="chip-more">{tr('See what to watch')}</span>
          </summary>
          <ul className="flags">
            {flags.map((f) => (
              <li key={f.code} className={`flag flag-${f.severity}`}>
                <span className="flag-sev">{tr(f.severity === 'critical' ? 'Critical' : 'Warning')}</span>
                <span>{f.message}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
