import { useMemo } from 'react';

// Decorative trading-candles background. Deterministic (seeded) so it looks the same on every load.
function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const W = 1800;
const H = 900;

export default function CandleBackdrop() {
  const { candles, line } = useMemo(() => {
    const rnd = seeded(7);
    const n = 110;
    const step = W / n;
    let price = H * 0.62;
    const out = [];
    const pts = [];
    for (let i = 0; i < n; i++) {
      const drift = -0.9 + Math.sin(i / 14) * 2.2; // gentle waves, slight uptrend
      const open = price;
      const close = Math.min(H * 0.9, Math.max(H * 0.15, open + drift * 4 + (rnd() - 0.5) * 34));
      const high = Math.min(open, close) - rnd() * 22;
      const low = Math.max(open, close) + rnd() * 22;
      out.push({ x: i * step + step / 2, open, close, high, low, up: close <= open });
      pts.push(`${(i * step + step / 2).toFixed(1)},${((open + close) / 2).toFixed(1)}`);
      price = close;
    }
    return { candles: out, line: pts.join(' ') };
  }, []);

  const bw = (W / 110) * 0.56;

  return (
    <div className="backdrop" aria-hidden="true">
      <svg className="backdrop-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bd-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#4C8DFF" stopOpacity="0.35" />
            <stop offset="1" stopColor="#4C8DFF" stopOpacity="0" />
          </linearGradient>
        </defs>
        {Array.from({ length: 9 }, (_, i) => (
          <line key={`h${i}`} x1="0" x2={W} y1={(H / 9) * (i + 0.5)} y2={(H / 9) * (i + 0.5)} className="bd-grid" />
        ))}
        {Array.from({ length: 16 }, (_, i) => (
          <line key={`v${i}`} y1="0" y2={H} x1={(W / 16) * (i + 0.5)} x2={(W / 16) * (i + 0.5)} className="bd-grid" />
        ))}
        <g className="bd-candles">
          {candles.map((c, i) => (
            <g key={i} className={c.up ? 'bd-up' : 'bd-down'}>
              <line x1={c.x} x2={c.x} y1={c.high} y2={c.low} strokeWidth="1.6" />
              <rect x={c.x - bw / 2} y={Math.min(c.open, c.close)} width={bw} height={Math.max(2, Math.abs(c.close - c.open))} rx="1.5" />
            </g>
          ))}
        </g>
        <polyline points={line} className="bd-line" />
        <polygon points={`0,${H} ${line} ${W},${H}`} fill="url(#bd-fade)" opacity="0.18" />
      </svg>
      <div className="backdrop-veil" />
    </div>
  );
}
