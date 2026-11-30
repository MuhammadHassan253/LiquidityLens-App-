import { money, pct, price, qty, RISK_COPY, lossMoney, lossPct } from '../lib/format.js';
import { tr, getUiLang } from '../lib/i18n.js';
import AssetIcon from './AssetIcon.jsx';

export function holdingPhrase(position, asset) {
  const n = qty(position.quantity);
  if (asset.assetClass === 'stock') return `${n} ${asset.name ? `${asset.name} ` : `${asset.base} `}shares`;
  if (asset.assetClass === 'commodity') return `${n} ${asset.unit} of ${(asset.name || asset.symbol).toLowerCase()}`;
  return `${n} ${asset.base}`;
}

const VERDICT = {
  LOW: 'Easy exit',
  MODERATE: 'Manageable exit',
  HIGH: 'Costly exit',
  SEVERE: 'Hard exit',
};

const SUBTITLE = {
  stock: 'US stock',
  crypto: 'Crypto, Binance spot',
  commodity: 'Commodity futures',
  demo: 'Demo asset',
};

function unitShort(position, asset) {
  if (asset.assetClass === 'stock') return 'shares';
  if (asset.assetClass === 'commodity') return asset.unit;
  return asset.base;
}

export default function ResultHero({ report }) {
  const { position, asset, scenarios, score, market } = report;
  const n = scenarios.find((s) => s.key === 'normal');
  const st = scenarios.find((s) => s.key === 'stressed');
  const q = asset.quote;
  const risk = RISK_COPY[score.class];
  const when = position.horizon.hours === 0 ? tr('right now') : getUiLang() === 'ur' ? tr(position.horizon.label) : position.horizon.label.toLowerCase();
  const up = market.priceChangePct24h >= 0;
  const symbolShown = asset.assetClass === 'crypto' ? asset.symbol.replace(/USDT$/, '') : asset.symbol;
  const title = asset.name || (asset.symbol === 'ABC-DEMO' ? 'ABC Token' : symbolShown);

  return (
    <section className="hero" aria-live="polite">
      <header className="asset-head">
        <AssetIcon symbol={asset.symbol} assetClass={asset.assetClass} size={56} />
        <div className="asset-title">
          <h1>{title}</h1>
          <p>{symbolShown}, {tr(SUBTITLE[asset.assetClass] || '')}</p>
        </div>
        <div className="asset-price">
          <span className="asset-price-value">{price(position.displayedPrice, q)}</span>
          <span className={`change ${up ? 'up' : 'down'}`}>{up ? '+' : ''}{pct(market.priceChangePct24h)}</span>
        </div>
      </header>

      <div className="ticket" aria-label="Sell preview">
        <div className="ticket-top">
          <span className="ticket-label">{tr('Sell preview, {when}', { when })}</span>
          <span className={`badge badge-${score.class}`}>{tr(VERDICT[score.class])}</span>
        </div>

        <div className="ticket-legs">
          <div className="leg">
            <span className="leg-label">{tr('You sell')}</span>
            <span className="leg-amount">{qty(position.quantity)} <small>{tr(unitShort(position, asset) === 'shares' ? 'Shares' : unitShort(position, asset))}</small></span>
            <span className="leg-sub">{tr('Worth {v} on screen', { v: money(position.displayedValue, q) })}</span>
          </div>
          <span className="leg-arrow" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <div className="leg leg-receive">
            <span className="leg-label">{tr('You receive, estimated')}</span>
            <span className="leg-amount">{money(n.headline.netProceeds, q)}</span>
            <span className="leg-sub">{tr('After walking down the order book')}</span>
          </div>
        </div>

        <dl className="ticket-rows">
          <div>
            <dt>{tr(position.feeBps ? 'Price impact and fees' : 'Price impact')}</dt>
            <dd className="cost">{lossMoney(n.headline.costAbs, q)} <span>({lossPct(n.headline.costPct)})</span></dd>
          </div>
          {report.pnl && (
            <div>
              <dt>{tr('Your profit or loss if you sell')}</dt>
              <dd className={report.pnl.byScenario.normal.pnlAbs >= 0 ? 'tone-keep' : 'tone-stress'}>
                {report.pnl.byScenario.normal.pnlAbs >= 0 ? '+' : '−'}{money(Math.abs(report.pnl.byScenario.normal.pnlAbs), q)} <span>({pct(report.pnl.byScenario.normal.pnlPct)})</span>
              </dd>
            </div>
          )}
          <div>
            <dt>{tr('On a rough market day')}</dt>
            <dd className="stress">{money(st.headline.netProceeds, q)} <span>({st.headline.costPct < 0 ? '+' : '−'}{pct(Math.abs(st.headline.costPct))})</span></dd>
          </div>
          <div>
            <dt>{tr('Liquidity score')}</dt>
            <dd className={`tone-${risk.tone}`}>{score.value.toFixed(0)} / 100 <span>{tr(risk.label.toLowerCase())}</span></dd>
          </div>
        </dl>
        <p className="ticket-foot">
          {getUiLang() === 'ur'
            ? tr(n.headline.costAbs > 0.005 ? 'Selling now would likely bring in {v}, about {c} less than the screen value.' : 'Selling now would likely bring in {v}, about the same as the screen value.', { v: money(n.headline.netProceeds, q), c: money(n.headline.costAbs, q) })
            : <>Selling your {holdingPhrase(position, asset)} {when} would likely bring in {money(n.headline.netProceeds, q)}
              {n.headline.costAbs > 0.005 ? `, about ${money(n.headline.costAbs, q)} less than the screen value.` : ', about the same as the screen value.'}</>}
        </p>
      </div>
    </section>
  );
}
