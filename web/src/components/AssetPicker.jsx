import { useEffect, useState } from 'react';
import { tr } from '../lib/i18n.js';
import AssetIcon from './AssetIcon.jsx';

export const CLASS_TABS = [
  ['stock', 'Stocks'],
  ['crypto', 'Crypto'],
  ['commodity', 'Commodities'],
  ['demo', 'Demo'],
];

// Gold, silver and oil also trade as ETFs (stocks) and tokenized gold (crypto); show those under Commodities too.
const COMMODITY_EXTRAS = ['PAXGUSDT', 'GLD', 'SLV', 'USO'];
const inTab = (a, tab) =>
  tab === 'commodity' ? a.assetClass === 'commodity' || COMMODITY_EXTRAS.includes(a.symbol) : a.assetClass === tab && !COMMODITY_EXTRAS.includes(a.symbol);

/** value: { symbol, assetClass, custom?: boolean } */
export default function AssetPicker({ assets, value, onChange }) {
  const [tab, setTab] = useState(value?.assetClass || 'demo');
  const [custom, setCustom] = useState(value?.custom ? value.symbol : '');

  useEffect(() => {
    if (!value) return;
    if (value.custom) {
      setTab(value.assetClass);
      setCustom(value.symbol);
    } else {
      const a = assets.find((x) => x.symbol === value.symbol);
      if (a && !inTab(a, tab)) setTab(COMMODITY_EXTRAS.includes(a.symbol) ? 'commodity' : a.assetClass);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.symbol, value?.custom, assets.length]);

  const list = assets.filter((a) => inTab(a, tab));
  const canCustom = tab === 'stock' || tab === 'crypto';

  return (
    <div className="asset-picker">
      <div className="tabs" role="tablist" aria-label="Asset type">
        {CLASS_TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {tr(label)}
          </button>
        ))}
      </div>
      <div className="tiles" role="radiogroup" aria-label="Asset">
        {list.map((a) => {
          const on = !value?.custom && value?.symbol === a.symbol;
          return (
            <button
              key={a.symbol} type="button" role="radio" aria-checked={on}
              className={`tile ${on ? 'on' : ''}`}
              onClick={() => onChange({ symbol: a.symbol, assetClass: a.assetClass, custom: false })}
            >
              <AssetIcon symbol={a.symbol} assetClass={a.assetClass} size={38} />
              <span className="tile-text">
                <span className="tile-name">{a.name.replace(/ \((demo data|thinner market)\)/, '')}</span>
                <span className="tile-sym">
                  {a.assetClass === 'demo' ? tr('Illustrative') : a.assetClass === 'commodity' ? tr('Priced per {u}', { u: a.unit }) : a.symbol.replace(/USDT$/, ' / USDT')}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {canCustom && (
        <label className={`custom-row ${value?.custom ? 'on' : ''}`}>
          <span>{tr(tab === 'stock' ? 'Or type any US ticker' : 'Or type any Binance pair')}</span>
          <input
            value={custom}
            placeholder={tab === 'stock' ? 'AMD, NFLX, BRK.B' : 'PEPEUSDT'}
            pattern={tab === 'stock' ? '[A-Za-z]{1,6}([.\\-][A-Za-z]{1,2})?' : '[A-Za-z0-9]{5,20}'}
            onChange={(e) => {
              const v = e.target.value.toUpperCase();
              setCustom(v);
              onChange(v ? { symbol: v, assetClass: tab, custom: true } : { symbol: list[0]?.symbol, assetClass: list[0]?.assetClass, custom: false });
            }}
          />
        </label>
      )}
    </div>
  );
}
