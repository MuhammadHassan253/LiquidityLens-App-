import { useEffect, useState } from 'react';
import AssetPicker from './AssetPicker.jsx';
import { tr } from '../lib/i18n.js';

export default function PositionForm({ config, onAnalyze, busy, preset }) {
  const assets = config?.assets || [];
  const [asset, setAsset] = useState({ symbol: 'ABC-DEMO', assetClass: 'demo', custom: false });
  const [amount, setAmount] = useState('1000');
  const [unit, setUnit] = useState('units'); // 'units' | 'usd'
  const [horizon, setHorizon] = useState('now');
  const [feeBps, setFeeBps] = useState('0');
  const [buyPrice, setBuyPrice] = useState('');

  useEffect(() => {
    if (!preset) return;
    const known = assets.some((a) => a.symbol === preset.symbol);
    setAsset({ symbol: preset.symbol, assetClass: preset.assetClass, custom: !known });
    if (preset.quantity) {
      setUnit('units');
      setAmount(String(preset.quantity));
    } else {
      setUnit('usd');
      setAmount(String(preset.valueUsd));
    }
    setHorizon(preset.horizon || 'now');
    setBuyPrice(preset.buyPrice ? String(preset.buyPrice) : '');
  }, [preset, assets]);

  const selected = assets.find((a) => a.symbol === asset.symbol);
  const unitWord =
    asset.assetClass === 'stock' ? 'Shares' : asset.assetClass === 'commodity' ? (selected?.unit || 'Units').replace(/^./, (c) => c.toUpperCase()) : 'Tokens';

  function submit(e) {
    e.preventDefault();
    const n = Number(amount);
    onAnalyze({
      symbol: asset.symbol,
      assetClass: asset.assetClass,
      ...(unit === 'usd' ? { valueUsd: n } : { quantity: n }),
      horizon,
      feeBps: Number(feeBps) || 0,
      ...(Number(buyPrice) > 0 ? { buyPrice: Number(buyPrice) } : {}),
    });
  }

  const note =
    selected?.note ||
    (asset.assetClass === 'crypto' ? tr('Live order book from Binance.') : asset.assetClass === 'stock' ? tr('Live price and spread with real volume and volatility. Order book depth is modeled, since US order book data is not free.') : null);

  return (
    <form className="position-form" onSubmit={submit}>
      <h2>{tr('What would you like to check?')}</h2>
      <AssetPicker assets={assets} value={asset} onChange={(v) => { if (v.symbol !== asset.symbol) setBuyPrice(''); setAsset(v); }} />
      {note && <p className="hint">{note}</p>}

      <div className="field">
        <span>{tr('How much do you hold?')}</span>
        <div className="amount-row">
          <input
            type="number" min="0" step="any" inputMode="decimal" value={amount}
            onChange={(e) => setAmount(e.target.value)} required aria-label={unit === 'usd' ? 'Amount in US dollars' : `${unitWord} held`}
          />
          <div className="seg" role="radiogroup" aria-label="Amount unit">
            <button type="button" role="radio" aria-checked={unit === 'units'} className={unit === 'units' ? 'on' : ''} onClick={() => setUnit('units')}>{tr(unitWord)}</button>
            <button type="button" role="radio" aria-checked={unit === 'usd'} className={unit === 'usd' ? 'on' : ''} onClick={() => setUnit('usd')}>USD</button>
          </div>
        </div>
        {unit === 'usd' && <small>{tr('We convert this at today’s price.')}</small>}
      </div>

      <label className="field">
        <span>{tr('What did you pay per {u}?', { u: tr(unitWord === 'Shares' ? 'share' : unitWord === 'Tokens' ? 'token' : unitWord.toLowerCase().replace(/s$/, '')) })} <em className="optional">{tr('optional')}</em></span>
        <div className="prefix-input">
          <span aria-hidden="true">$</span>
          <input type="number" min="0" step="any" inputMode="decimal" value={buyPrice} onChange={(e) => setBuyPrice(e.target.value)} placeholder="e.g. 9.50" />
        </div>
        <small>{tr('Add it to see your real profit or loss after selling.')}</small>
      </label>

      <fieldset className="field">
        <legend>{tr('When would you need the money?')}</legend>
        <div className="horizons">
          {(config?.horizons || []).map((h) => (
            <label key={h.key} className={`chip ${horizon === h.key ? 'on' : ''}`}>
              <input type="radio" name="horizon" value={h.key} checked={horizon === h.key} onChange={() => setHorizon(h.key)} />
              {tr(h.key === 'now' ? 'Right now' : h.label.replace('Within ', ''))}
            </label>
          ))}
        </div>
      </fieldset>

      <details className="more-options">
        <summary>{tr('Trading fee')}</summary>
        <label className="field">
          <span>{tr('Fee in basis points')}</span>
          <input type="number" min="0" max="500" step="1" value={feeBps} onChange={(e) => setFeeBps(e.target.value)} />
          <small>{tr('Leave at 0 to match our proposal, which excludes fees. 10 bps is 0.1%.')}</small>
        </label>
      </details>

      <button className="primary" type="submit" disabled={busy || !(Number(amount) > 0) || !asset.symbol}>
        {tr(busy ? 'Checking the market…' : 'Show me my exit')}
      </button>
    </form>
  );
}
