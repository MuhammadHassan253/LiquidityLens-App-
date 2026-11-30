const STABLE = ['USD', 'USDT', 'USDC', 'FDUSD', 'TUSD', 'BUSD', 'DAI'];

export function money(x, quote = 'USD', { compact = false } = {}) {
  if (x === null || x === undefined || !Number.isFinite(Number(x))) return '—';
  const n = Number(x);
  const digits = Math.abs(n) >= 1000 ? 0 : Math.abs(n) >= 1 ? 2 : 6;
  const s = compact && Math.abs(n) >= 1e5
    ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n)
    : n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: Math.min(digits, 2) });
  return STABLE.includes(quote) ? `$${s}` : `${s} ${quote}`;
}

export function price(x, quote = 'USD') {
  if (!Number.isFinite(Number(x))) return '—';
  const n = Number(x);
  const digits = n >= 1000 ? 2 : n >= 1 ? 4 : 8;
  const s = n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 2 });
  return STABLE.includes(quote) ? `$${s}` : `${s} ${quote}`;
}

export function pct(x, d = 2) {
  if (x === null || x === undefined || !Number.isFinite(Number(x))) return '—';
  return `${Number(x).toFixed(d)}%`;
}

/** Exit cost in words-friendly form: tiny costs read as "under 0.01%". */
export function costPct(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return '—';
  if (n < 0.01) return 'under 0.01%';
  return `${n.toFixed(2)}%`;
}

export function qty(x) {
  if (!Number.isFinite(Number(x))) return '—';
  return Number(x).toLocaleString('en-US', { maximumFractionDigits: 6 });
}

export function short(hex, n = 6) {
  if (!hex) return '';
  return `${hex.slice(0, n + 2)}…${hex.slice(-n)}`;
}

export const RISK_COPY = {
  LOW: { label: 'Low exit risk', tone: 'keep' },
  MODERATE: { label: 'Moderate exit risk', tone: 'caution' },
  HIGH: { label: 'High exit risk', tone: 'cost' },
  SEVERE: { label: 'Severe exit risk', tone: 'stress' },
};

/** Exit cost as a signed amount: a cost shows as −$x; a tiny gain (bid above last price) as +$x. */
export function lossMoney(x, quote = 'USD') {
  const n = Number(x);
  return n < 0 ? `+${money(-n, quote)}` : `−${money(n, quote)}`;
}
/** Percentage without a stray minus: a negative cost reads as +x%. */
export function lossPct(x, d = 2) {
  const n = Number(x);
  return n < 0 ? `+${pct(-n, d)}` : pct(n, d);
}
