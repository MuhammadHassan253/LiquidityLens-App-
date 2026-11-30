import { money, pct, price, qty, lossMoney, lossPct } from '../lib/format.js';

const FEAS = { FEASIBLE: 'Feasible', STRAINED: 'Strained', UNREALISTIC: 'Unrealistic' };

export default function Scenarios({ report, selected, onSelect }) {
  const { asset, position } = report;
  const q = asset.quote;
  return (
    <div className="scenarios" role="radiogroup" aria-label="Exit scenarios">
      {report.scenarios.map((s) => {
        const keep = Math.max(0, Math.min(100, (s.headline.netProceeds / position.displayedValue) * 100));
        const a = s.assumptions;
        return (
          <button
            key={s.key}
            type="button"
            role="radio"
            aria-checked={selected === s.key}
            className={`scenario scenario-${s.key} ${selected === s.key ? 'on' : ''}`}
            onClick={() => onSelect(s.key)}
          >
            <span className="scenario-name">{s.label}</span>
            <span className="scenario-proceeds">{money(s.headline.netProceeds, q)}</span>
            <span className="scenario-cost">{lossMoney(s.headline.costAbs, q)} ({lossPct(s.headline.costPct)})</span>
            <span className="mini-bar"><span style={{ width: `${keep}%` }} /></span>
            <dl className="scenario-detail">
              {s.horizon ? (
                <>
                  <div><dt>Plan</dt><dd>{s.horizon.slices} slices of {qty(s.horizon.sliceQty)} {asset.base}</dd></div>
                  <div><dt>Share of expected volume</dt><dd>{pct(s.horizon.participationPct, 1)}, {FEAS[s.horizon.feasibility].toLowerCase()}</dd></div>
                  <div><dt>Square-root impact</dt><dd>{pct(s.horizon.sqrtImpactPct)}</dd></div>
                  {s.horizon.fallbackToImmediate && <div className="warn-row"><dt>Note</dt><dd>Horizon too short for this volume, so the immediate estimate is used</dd></div>}
                  <div><dt>If sold immediately</dt><dd>{money(s.immediate.netProceeds, q)}</dd></div>
                </>
              ) : (
                <>
                  <div><dt>Average fill</dt><dd>{price(s.immediate.avgFillPrice, q)}</dd></div>
                  <div><dt>Worst fill</dt><dd>{price(s.immediate.worstFillPrice, q)}</dd></div>
                  <div><dt>Price levels used</dt><dd>{s.immediate.levelsUsed}</dd></div>
                </>
              )}
              {s.immediate.bookExhausted && (
                <div className="warn-row"><dt>Book exhausted</dt><dd>{qty(s.immediate.unfilledQty)} {asset.base} beyond visible bids</dd></div>
              )}
              <div><dt>Typical price move (1σ)</dt><dd>±{money(s.priceRisk1Sigma.abs, q)}</dd></div>
            </dl>
            <span className="assumptions">
              {s.key === 'normal'
                ? 'As observed now'
                : `Spread ×${a.spreadMultiplier}, bid size −${Math.round((1 - a.depthMultiplier) * 100)}%, bids ${Math.round((a.priceDistanceStretch - 1) * 100)}% further out, volume ${a.volumeMultiplier >= 1 ? '+' : '−'}${Math.round(Math.abs(a.volumeMultiplier - 1) * 100)}%`}
            </span>
          </button>
        );
      })}
    </div>
  );
}
