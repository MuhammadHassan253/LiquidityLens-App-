import { useEffect, useState } from 'react';
import { tr } from '../lib/i18n.js';

const DURATION = 4000;

// 4-second intro: candles rise inside the lens, name and tagline fade in. Tap, click or any key skips.
export default function Splash() {
  const [phase, setPhase] = useState('show');

  useEffect(() => {
    if (phase !== 'show') return undefined;
    const close = () => setPhase('leaving');
    const t = setTimeout(close, DURATION);
    window.addEventListener('keydown', close);
    return () => { clearTimeout(t); window.removeEventListener('keydown', close); };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'leaving') return undefined;
    const t = setTimeout(() => setPhase('done'), 450);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === 'done') return null;

  return (
    <div className={`splash ${phase === 'leaving' ? 'leaving' : ''}`} onClick={() => setPhase('leaving')} role="dialog" aria-label="LiquidityLens is loading">
      <div className="splash-inner">
        <svg className="splash-mark" viewBox="0 0 64 64" aria-hidden="true">
          <defs>
            <linearGradient id="sp-tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#16233A" /><stop offset="1" stopColor="#070C16" /></linearGradient>
            <clipPath id="sp-glass"><circle cx="28" cy="28" r="12.7" /></clipPath>
          </defs>
          <rect width="64" height="64" rx="14" fill="url(#sp-tile)" />
          <g clipPath="url(#sp-glass)">
            <g className="sp-c sp-c1"><rect x="20.44" y="26.2" width="1.44" height="11.7" rx="0.72" fill="#EF4444" /><rect x="18.73" y="28.9" width="4.86" height="6.3" rx="0.81" fill="#EF4444" /></g>
            <g className="sp-c sp-c2"><rect x="27.28" y="21.7" width="1.44" height="13.5" rx="0.72" fill="#22C55E" /><rect x="25.57" y="24.4" width="4.86" height="8.1" rx="0.81" fill="#22C55E" /></g>
            <g className="sp-c sp-c3"><rect x="34.12" y="18.1" width="1.44" height="11.7" rx="0.72" fill="#22C55E" /><rect x="32.41" y="19.9" width="4.86" height="7.2" rx="0.81" fill="#22C55E" /></g>
          </g>
          <circle cx="28" cy="28" r="15" fill="none" stroke="#fff" strokeWidth="4.2" className="sp-ring" />
          <line x1="39" y1="39" x2="49" y2="49" stroke="#fff" strokeWidth="5.4" strokeLinecap="round" className="sp-handle" />
        </svg>
        <h1 className="splash-name">Liquidity<span>Lens</span></h1>
        <p className="splash-tag">{tr('See what selling really costs')}</p>
        <div className="splash-bar"><span /></div>
        <p className="splash-skip">{tr('Tap anywhere to skip')}</p>
      </div>
    </div>
  );
}
