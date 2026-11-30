import { useState } from 'react';
import { tr } from '../lib/i18n.js';

const DEFAULT = ['TSLA', 'NVDA', 'GOLD', 'WTI', 'BTCUSDT', 'JOEUSDT'];

export default function CompareForm({ config, onCompare, busy }) {
  const assets = (config?.assets || []).filter((a) => a.assetClass !== 'demo');
  const [picked, setPicked] = useState(DEFAULT);
  const [extra, setExtra] = useState([]); // custom tickers [{symbol, assetClass}]
  const [custom, setCustom] = useState('');
  const [customClass, setCustomClass] = useState('stock');
  const [valueUsd, setValueUsd] = useState('50000');
  const [horizon, setHorizon] = useState('now');

  const total = picked.length + extra.length;
  const toggle = (s) => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));

  function addCustom() {
    const s = custom.trim().toUpperCase();
    if (!s || extra.some((x) => x.symbol === s) || picked.includes(s)) return;
    setExtra([...extra, { symbol: s, assetClass: customClass, name: s }]);
    setCustom('');
  }

  function submit(e) {
    e.preventDefault();
    const list = [
      ...assets.filter((a) => picked.includes(a.symbol)).map((a) => ({ symbol: a.symbol, assetClass: a.assetClass, name: a.name })),
      ...extra,
    ];
    onCompare({ assets: list, valueUsd: Number(valueUsd), horizon });
  }

  return (
    <form className="position-form" onSubmit={submit}>
      <h2>{tr('Which would be easiest to sell?')}</h2>
      <p className="hint">{tr('We sell the same dollar amount of each and rank them.')}</p>

      <label className="field">
        <span>{tr('Amount to sell (USD)')}</span>
        <input type="number" min="1" step="any" value={valueUsd} onChange={(e) => setValueUsd(e.target.value)} required />
      </label>

      <fieldset className="field">
        <legend>Assets ({total} of 2–8)</legend>
        {[['stock', 'Stocks & ETFs'], ['crypto', 'Crypto'], ['commodity', 'Commodities']].map(([cls, label]) => (
          <div key={cls} className="pick-group">
            <span className="pick-label">{label}</span>
            <div className="horizons">
              {assets.filter((a) => a.assetClass === cls).map((a) => (
                <label key={a.symbol} className={`chip ${picked.includes(a.symbol) ? 'on' : ''}`} title={a.name}>
                  <input type="checkbox" checked={picked.includes(a.symbol)} onChange={() => toggle(a.symbol)}
                    disabled={!picked.includes(a.symbol) && total >= 8} />
                  {cls === 'commodity' ? a.name.replace('Crude oil ', 'Oil ').replace(/[()]/g, '') : a.symbol.replace(/USDT$/, '')}
                </label>
              ))}
            </div>
          </div>
        ))}
        {extra.length > 0 && (
          <div className="horizons">
            {extra.map((x) => (
              <button key={x.symbol} type="button" className="chip on" onClick={() => setExtra(extra.filter((y) => y !== x))} aria-label={`Remove ${x.symbol}`}>
                {x.symbol} ✕
              </button>
            ))}
          </div>
        )}
        <div className="amount-row add-row">
          <select value={customClass} onChange={(e) => setCustomClass(e.target.value)} aria-label="Custom asset type">
            <option value="stock">US ticker</option>
            <option value="crypto">Binance pair</option>
          </select>
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={customClass === 'stock' ? 'AMD' : 'PEPEUSDT'} aria-label="Custom symbol"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }} />
          <button type="button" onClick={addCustom} disabled={!custom.trim() || total >= 8}>{tr('Add')}</button>
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>{tr('When do you need to be out?')}</legend>
        <div className="horizons">
          {(config?.horizons || []).map((h) => (
            <label key={h.key} className={`chip ${horizon === h.key ? 'on' : ''}`}>
              <input type="radio" name="c-horizon" checked={horizon === h.key} onChange={() => setHorizon(h.key)} />
              {tr(h.key === 'now' ? 'Right now' : h.label.replace('Within ', ''))}
            </label>
          ))}
        </div>
      </fieldset>

      <button className="primary" type="submit" disabled={busy || total < 2 || total > 8 || !(Number(valueUsd) > 0)}>
        {busy ? tr('Checking the markets…') : tr('Compare {n} holdings', { n: total })}
      </button>
    </form>
  );
}
