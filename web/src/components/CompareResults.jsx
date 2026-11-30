import { money, pct, costPct, RISK_COPY } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import AssetIcon from './AssetIcon.jsx';

// Log scale: exit costs range from a few basis points to tens of percent.
const MIN = 0.01;
const MAX = 100;
const pos = (v) => {
  const x = Math.min(Math.max(v, MIN), MAX);
  return ((Math.log10(x) - Math.log10(MIN)) / (Math.log10(MAX) - Math.log10(MIN))) * 100;
};
const TICKS = [0.01, 0.1, 1, 10, 100];

export default function CompareResults({ data, onOpen }) {
  const ok = data.rows.filter((r) => !r.error);
  const failed = data.rows.filter((r) => r.error);
  const when = data.horizon.hours === 0 ? 'right now' : `over ${data.horizon.label.replace('Within ', '').toLowerCase()}`;
  const best = ok[0];
  const worst = ok[ok.length - 1];

  return (
    <div className="compare">
      <section className="hero">
        <p className="hero-position">Selling {money(data.valueUsd)} of each asset {when}</p>
        {ok.length >= 2 ? (
          <h1 className="hero-line compare-line">
            {best.name} would be the easiest to sell, costing {costPct(best.normal.costPct)}. {worst.name} would be the hardest, at {costPct(worst.normal.costPct)}.
          </h1>
        ) : (
          <h1 className="hero-line compare-line">Not enough assets loaded to compare.</h1>
        )}
      </section>

      {ok.length > 0 && (
        <section className="ladder-wrap" aria-labelledby="cmp-chart-h">
          <div className="panel-head">
            <h2 id="cmp-chart-h">{tr('What leaving would cost')}</h2>
            <span className="provider">Log scale. Bar = normal market; line extends to stressed market.</span>
          </div>
          <div className="cmp-chart" role="img" aria-label="Exit cost comparison chart">
            {ok.map((r) => (
              <div className="cmp-row" key={r.symbol}>
                <span className="cmp-name"><AssetIcon symbol={r.symbol} assetClass={r.assetClass} size={22} />{r.name}</span>
                <span className="cmp-track">
                  <span className="cmp-stress" style={{ left: `${pos(r.normal.costPct)}%`, width: `${Math.max(0, pos(r.stressed.costPct) - pos(r.normal.costPct))}%` }} />
                  <span className={`cmp-bar risk-${r.riskClass}`} style={{ width: `${Math.max(pos(r.normal.costPct), 0.8)}%` }} />
                </span>
                <span className="cmp-val">{pct(r.normal.costPct)}</span>
              </div>
            ))}
            <div className="cmp-row cmp-axis" aria-hidden="true">
              <span className="cmp-name" />
              <span className="cmp-track">
                {TICKS.map((t) => <span key={t} className="cmp-tick" style={{ left: `${pos(t)}%` }}>{t}%</span>)}
              </span>
              <span className="cmp-val" />
            </div>
          </div>
        </section>
      )}

      <section className="score-panel table-wrap" aria-labelledby="cmp-table-h">
        <div className="panel-head">
          <h2 id="cmp-table-h">{tr('From easiest to hardest')}</h2>
          <span className="provider">Compared {new Date(data.comparedAt).toLocaleTimeString()}</span>
        </div>
        <div className="scroll-x">
          <table className="components cmp-table">
            <thead>
              <tr>
                <th scope="col">Rank</th><th scope="col">Asset</th><th scope="col">Score</th>
                <th scope="col">You get (normal)</th><th scope="col">Cost, normal day</th><th scope="col">Cost, rough day</th>
                <th scope="col">Spread</th><th scope="col">Share of daily volume</th><th scope="col"><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {ok.map((r, i) => (
                <tr key={r.symbol}>
                  <td>{i + 1}</td>
                  <th scope="row">
                    <span className="cmp-asset"><AssetIcon symbol={r.symbol} assetClass={r.assetClass} size={26} />{r.name}</span> <small className="muted">{r.symbol}</small>
                    <span className="tags">
                      <span className="tag">{{ stock: 'Stock', demo: 'Demo', crypto: 'Crypto', commodity: 'Commodity' }[r.assetClass]}</span>
                      {r.modeledDepth && <span className="tag tag-model" title="Order book modeled from real volume and volatility">Modeled depth</span>}
                      {/cache/.test(r.source) && <span className="tag tag-warn">Cached</span>}
                    </span>
                  </th>
                  <td className={`tone-${RISK_COPY[r.riskClass].tone}`}>{Math.round(r.score)} <small>{RISK_COPY[r.riskClass].label.replace(' exit risk', '')}</small></td>
                  <td>{money(r.normal.netProceeds)}</td>
                  <td className="cost">{pct(r.normal.costPct)}</td>
                  <td className="stress">{pct(r.stressed.costPct)}</td>
                  <td>{Number(r.spreadBps).toFixed(1)} bps</td>
                  <td>{r.pctOfDailyVolume < 0.001 ? '<0.001%' : pct(r.pctOfDailyVolume, 3)}</td>
                  <td><button type="button" onClick={() => onOpen(r)}>{tr('Open')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {failed.length > 0 && (
          <ul className="flags">
            {failed.map((r) => (
              <li key={r.symbol} className="flag flag-warning"><span className="flag-sev">{r.symbol}</span><span>{r.error}</span></li>
            ))}
          </ul>
        )}
        <p className="hint">{tr('Open any row for the full report, AI explanation and on-chain registration.')}</p>
      </section>
    </div>
  );
}
