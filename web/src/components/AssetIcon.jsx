import { useState } from 'react';

// Picture for every asset:
// - crypto: CC0 coin icons bundled in /public/icons/crypto (cryptocurrency-icons package)
// - commodities and commodity ETFs: simple original drawings (gold bar, oil barrel, flame…)
// - stocks: the company logo from a public logo service, with a lettered tile as a fallback
// - anything else (or a failed image): a lettered tile

const QUOTES = /(USDT|USDC|FDUSD|TUSD|BUSD|DAI)$/;

function Bar({ c1, c2, c3 }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id={`g-${c1}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c1} /><stop offset="1" stopColor={c2} />
        </linearGradient>
      </defs>
      <path d="M9 25 L13 17 H27 L31 25 Z" fill={`url(#g-${c1})`} stroke={c3} strokeWidth="1" strokeLinejoin="round" />
      <path d="M4 33 L8 25 H20 L24 33 Z" fill={`url(#g-${c1})`} stroke={c3} strokeWidth="1" strokeLinejoin="round" />
      <path d="M16 33 L20 25 H32 L36 33 Z" fill={`url(#g-${c1})`} stroke={c3} strokeWidth="1" strokeLinejoin="round" />
      <path d="M14.5 19 H25" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function Barrel({ body, band, drop }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <rect x="10" y="8" width="20" height="26" rx="4" fill={body} />
      <rect x="9" y="13" width="22" height="2.6" rx="1.3" fill={band} />
      <rect x="9" y="26" width="22" height="2.6" rx="1.3" fill={band} />
      <path d="M20 16.5 C17.8 19.5 17 20.8 17 22 a3 3 0 0 0 6 0 c0-1.2-.8-2.5-3-5.5Z" fill={drop} />
    </svg>
  );
}

function Flame() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <path d="M20 5 C23 11 30 14 30 23 a10 10 0 0 1-20 0 c0-5 3-7 4.5-10 .8 3 2 4.4 3.5 5 C18 13 18.5 9 20 5Z" fill="#3b82f6" />
      <path d="M20 17 c1.6 3 4.5 4.5 4.5 8.5 a4.5 4.5 0 0 1-9 0 c0-2.6 1.6-3.6 2.4-5.2 .5 1.4 1.2 2 2 2.3 C19.6 21 19.4 19 20 17Z" fill="#bfdbfe" />
    </svg>
  );
}

function Coil() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <ellipse cx="20" cy="27" rx="13" ry="6" fill="none" stroke="#b45309" strokeWidth="3" />
      <ellipse cx="20" cy="21" rx="13" ry="6" fill="none" stroke="#d97706" strokeWidth="3" />
      <ellipse cx="20" cy="15" rx="13" ry="6" fill="none" stroke="#f59e0b" strokeWidth="3" />
    </svg>
  );
}

function IndexChart() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <rect x="7" y="22" width="5" height="11" rx="1.5" fill="#60a5fa" />
      <rect x="15" y="17" width="5" height="16" rx="1.5" fill="#3b82f6" />
      <rect x="23" y="12" width="5" height="21" rx="1.5" fill="#2563eb" />
      <path d="M6 18 L14 12 L21 14 L33 6" fill="none" stroke="#22c55e" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const GOLD = <Bar c1="#fde68a" c2="#d97706" c3="#b45309" />;
const SILVER = <Bar c1="#f1f5f9" c2="#94a3b8" c3="#64748b" />;
const PLAT = <Bar c1="#e2e8f0" c2="#a5b4fc" c3="#6366f1" />;
const DRAWN = {
  GOLD, GLD: GOLD,
  SILVER, SLV: SILVER,
  PLATINUM: PLAT,
  WTI: <Barrel body="#1f2937" band="#4b5563" drop="#facc15" />,
  USO: <Barrel body="#1f2937" band="#4b5563" drop="#facc15" />,
  BRENT: <Barrel body="#1e3a5f" band="#3b5b85" drop="#facc15" />,
  NATGAS: <Flame />,
  COPPER: <Coil />,
  SPY: <IndexChart />,
};

const TILE_COLORS = ['#2563eb', '#7c3aed', '#0891b2', '#db2777', '#ea580c', '#16a34a', '#4f46e5', '#0d9488'];
function tileColor(s) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TILE_COLORS[h % TILE_COLORS.length];
}

export function assetLabel(symbol) {
  return String(symbol || '').replace('-DEMO', '').replace(QUOTES, '');
}

export default function AssetIcon({ symbol, assetClass, size = 40, className = '' }) {
  const [failed, setFailed] = useState(false);
  const label = assetLabel(symbol);
  const style = { width: size, height: size, '--ai-size': `${size}px` };
  const drawn = DRAWN[symbol];
  const pax = symbol === 'PAXGUSDT';

  if (drawn && !pax) return <span className={`asset-icon drawn ${className}`} style={style} aria-hidden="true">{drawn}</span>;

  let src = null;
  if (!failed) {
    if (assetClass === 'crypto') src = `/icons/crypto/${label.toLowerCase()}.svg`;
    else if (assetClass === 'stock') src = `https://financialmodelingprep.com/image-stock/${encodeURIComponent(label.replace('.', '-'))}.png`;
  }
  if (src) {
    return (
      <span className={`asset-icon ${assetClass === 'stock' ? 'logo' : 'coin'} ${className}`} style={style} aria-hidden="true">
        <img src={src} alt="" width={size} height={size} loading="lazy" onError={() => setFailed(true)} referrerPolicy="no-referrer" />
      </span>
    );
  }
  const mono = label.slice(0, label.length > 4 ? 3 : 4);
  return (
    <span className={`asset-icon tile ${className}`} style={{ ...style, background: tileColor(label) }} aria-hidden="true">
      <span style={{ fontSize: size * (mono.length > 3 ? 0.21 : mono.length > 2 ? 0.27 : 0.38) }}>{mono}</span>
    </span>
  );
}
