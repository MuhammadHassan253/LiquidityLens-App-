// Canonical JSON used for report fingerprints.
// Same function runs on the server (to show the hash) and in the browser (to re-verify it),
// so a report produces the identical byte string — and therefore identical hash — everywhere.
//
// Rules: object keys sorted recursively, no whitespace, `undefined` values dropped,
// and the `registration` block (on-chain receipt, added AFTER hashing) excluded.

export const HASH_EXCLUDED_KEYS = ['registration'];

export function canonicalize(value) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) return 'null';
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((v) => (v === undefined ? 'null' : canonicalize(v))).join(',') + ']';
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalize(value[k])).join(',') + '}';
}

/** The exact string that gets hashed for a report. */
export function hashableReportString(report) {
  const copy = { ...report };
  for (const k of HASH_EXCLUDED_KEYS) delete copy[k];
  return canonicalize(copy);
}

/** Minimal, holdings-free metadata stored on-chain, e.g. "AVAXUSDT|v1|HIGH|62". */
export function onChainMetadata(report) {
  return [report.asset.symbol, 'v1', report.score.class, Math.round(report.score.value)].join('|').slice(0, 128);
}
