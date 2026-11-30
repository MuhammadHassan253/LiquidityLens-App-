import { money, costPct, RISK_COPY } from '../lib/format.js';
import { t, dirOf } from '../lib/i18n.js';
import AssetIcon from './AssetIcon.jsx';

export default function PortfolioResults({ data, lang, onOpen }) {
  const L = t(lang);
  const tot = data.totals;
  const ok = data.rows.filter((r) => !r.error);
  const failed = data.rows.filter((r) => r.error);
  const maxCost = Math.max(0.05, ...ok.map((r) => r.stressed.costPct));
  const hasPnl = tot.costBasis != null;
  const s = data.summary;

  return (
    <div className="portfolio">
      <section className="hero pf-hero">
        <div className="pf-flow">
          <div>
            <span className="pf-label">{L.pfShown}</span>
            <strong className="pf-shown">{money(tot.displayedValue)}</strong>
          </div>
          <span className="pf-arrow" aria-hidden="true">→</span>
          <div>
            <span className="pf-label">{L.pfGet}</span>
            <strong className="pf-get">{money(tot.realValue)}</strong>
          </div>
        </div>
        <div className="pf-stats">
          <div><span>{L.pfHidden}</span><strong className="cost">−{money(tot.hiddenCost)} <small>({costPct(tot.hiddenCostPct)})</small></strong></div>
          <div><span>{L.pfStressed}</span><strong className="stress">{money(tot.stressedValue)} <small>(−{costPct(tot.stressedCostPct)})</small></strong></div>
          {hasPnl && (
            <>
              <div><span>{tot.paperPnl >= 0 ? L.pfPaper : L.pfLossPaper}</span><strong className={tot.paperPnl >= 0 ? 'keep' : 'stress'}>{tot.paperPnl >= 0 ? '+' : '−'}{money(Math.abs(tot.paperPnl))}</strong></div>
              <div><span>{tot.realPnl >= 0 ? L.pfReal : L.pfLossReal}</span><strong className={tot.realPnl >= 0 ? 'keep' : 'stress'}>{tot.realPnl >= 0 ? '+' : '−'}{money(Math.abs(tot.realPnl))}</strong></div>
            </>
          )}
        </div>
      </section>

      {s && (
        <section className="ai-panel pf-summary" dir={dirOf(s.lang)} lang={s.lang}>
          <div className="panel-head" dir="ltr">
            <h2>{L.pfSummary}</h2>
            <span className="provider">{s.via === 'gemini' ? `Gemini · ${s.model}` : 'Rule-based'}</span>
          </div>
          <p className="ai-headline">{s.headline}</p>
          {s.grounding?.numbersChecked > 0 && s.grounding.passed && (
            <span className="grounding pass" dir="ltr">All {s.grounding.numbersChecked} figures traced to the analysis</span>
          )}
          <ul className="takeaways">
            {s.points.map((p, i) => <li key={i}><span className="tk-n" aria-hidden="true">{i + 1}</span><span>{p}</span></li>)}
          </ul>
        </section>
      )}

      {ok.length > 0 && (
        <section className="ladder-wrap" aria-labelledby="pf-chart-h">
          <div className="panel-head">
            <h2 id="pf-chart-h" dir={dirOf(lang)}>{L.pfChart}</h2>
            <span className="legend-inline">
              <span className="lg lg-cost" />{L.pfNormal}
              <span className="lg lg-stress" />{L.pfStress}
            </span>
          </div>
          <div className="pf-bars" role="img" aria-label={L.pfChart}>
            {ok.map((r) => (
              <div className="pf-bar-row" key={r.symbol}>
                <span className="pf-bar-name"><AssetIcon symbol={r.symbol} assetClass={r.assetClass} size={22} />{r.symbol.replace(/USDT$/, '')}</span>
                <div className="pf-bar-track">
                  <span className="pf-bar stress" style={{ width: `${(r.stressed.costPct / maxCost) * 100}%` }} />
                  <span className="pf-bar cost" style={{ width: `${(r.normal.costPct / maxCost) * 100}%` }} />
                </div>
                <span className="pf-bar-val">{costPct(r.normal.costPct)} <small>/ {costPct(r.stressed.costPct)}</small></span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="ladder-wrap pf-table-wrap">
        <table className="pf-table">
          <thead>
            <tr><th>Asset</th><th>Shown</th><th>You get</th><th>Cost</th><th>Risk</th>{hasPnl && <th>Real P&amp;L</th>}<th /></tr>
          </thead>
          <tbody>
            {ok.map((r) => (
              <tr key={r.symbol}>
                <td className="pf-asset"><AssetIcon symbol={r.symbol} assetClass={r.assetClass} size={30} /><span><strong>{r.name}</strong><small>{Number(r.quantity).toLocaleString('en-US', { maximumFractionDigits: 6 })} × {money(r.price)}</small></span></td>
                <td>{money(r.displayedValue)}</td>
                <td className="keep">{money(r.normal.netProceeds)}</td>
                <td className="cost">−{money(r.normal.costAbs)}</td>
                <td><span className={`risk risk-${r.riskClass.toLowerCase()}`}>{(RISK_COPY[r.riskClass]?.label || r.riskClass).replace(' exit risk', '')}</span></td>
                {hasPnl && (
                  <td className={r.pnl ? (r.pnl.real >= 0 ? 'keep' : 'stress') : ''}>
                    {r.pnl ? `${r.pnl.real >= 0 ? '+' : '−'}${money(Math.abs(r.pnl.real))}` : '—'}
                    {r.pnl?.turnsToLoss && <small>profit turns to loss</small>}
                  </td>
                )}
                <td><button type="button" className="link" onClick={() => onOpen(r)}>{L.pfOpen}</button></td>
              </tr>
            ))}
            {failed.map((r) => (
              <tr key={r.symbol} className="pf-failed">
                <td><strong>{r.name || r.symbol}</strong></td>
                <td colSpan={hasPnl ? 6 : 5}>{r.error}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
