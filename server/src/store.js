// Off-chain report storage (JSON files). Full financial data and holdings stay here — never on-chain.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from './env.js';

const DIR = path.join(DATA_ROOT, 'reports');
fs.mkdirSync(DIR, { recursive: true });

const ID_RE = /^LL-\d{8}-[A-Z0-9]{6}$/;
const file = (id) => path.join(DIR, `${id}.json`);

export function isValidId(id) {
  return ID_RE.test(String(id));
}

export function saveReport(report) {
  fs.mkdirSync(DIR, { recursive: true }); // /tmp can be cleared between serverless invocations
  fs.writeFileSync(file(report.id), JSON.stringify(report, null, 2));
  return report;
}

export function loadReport(id) {
  if (!isValidId(id) || !fs.existsSync(file(id))) return null;
  return JSON.parse(fs.readFileSync(file(id), 'utf8'));
}

export function listReports(limit = 50) {
  if (!fs.existsSync(DIR)) return [];
  return fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const r = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
      return {
        id: r.id,
        createdAt: r.createdAt,
        symbol: r.asset.symbol,
        riskClass: r.score.class,
        score: r.score.value,
        hasExplanation: Boolean(r.explanation),
        registered: Boolean(r.registration),
        txHash: r.registration?.txHash || null,
      };
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, limit);
}
