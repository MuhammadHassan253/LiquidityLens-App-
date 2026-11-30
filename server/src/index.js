import './env.js';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { getSnapshot, SUPPORTED_ASSETS } from './marketData.js';
import { analyze, HORIZONS, SCENARIOS, METHODOLOGY_VERSION } from './engine.js';
import { explain, ask, aiStatus } from './explainer.js';
import { saveReport, loadReport, listReports } from './store.js';
import { hashReport, reportIdToBytes32 } from './hash.js';
import { onChainMetadata } from '../../shared/canonical.js';
import { runAssistant } from './assistant.js';
import { scanPortfolio, analyzePortfolio, summarizePortfolio } from './portfolio.js';
import { marketNews } from './news.js';
import { geminiLive } from './gemini.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use('/api/portfolio/scan', express.json({ limit: '8mb' })); // screenshots
app.use(express.json({ limit: '2mb' }));

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: err.message || 'Server error' });
  });

/**
 * Find a report by ID. On serverless hosts (Vercel) each request may land on a fresh instance with
 * an empty /tmp, so the browser also sends the report it holds; we accept it if the ID matches.
 */
function findReport(req) {
  const stored = loadReport(req.params.id);
  if (stored) return stored;
  const sent = req.body?.report;
  if (sent && sent.id === req.params.id && sent.schema === 'liquiditylens.report/v1' && sent.asset && sent.scenarios) {
    saveReport(sent);
    return sent;
  }
  return null;
}

/** Report + its fingerprint info, as sent to the UI. */
function withFingerprint(report) {
  return {
    report,
    fingerprint: {
      reportHash: hashReport(report),
      reportIdBytes32: reportIdToBytes32(report.id),
      metadata: onChainMetadata(report),
      algorithm: 'keccak256(canonical JSON, keys sorted, "registration" excluded)',
    },
  };
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    methodologyVersion: METHODOLOGY_VERSION,
    ai: aiStatus(),
    chain: {
      chainId: Number(process.env.CHAIN_ID || 43113),
      registryAddress: process.env.REGISTRY_ADDRESS || null,
    },
  });
});

app.get('/api/config', (req, res) => {
  res.json({
    assets: SUPPORTED_ASSETS,
    horizons: Object.values(HORIZONS),
    scenarios: SCENARIOS,
    ai: aiStatus(),
    gemini: { live: geminiLive(), features: ['assistant', 'vision', 'search-grounding', 'urdu'] },
  });
});

// Step 3: collect indicators
app.get('/api/market/:symbol', wrap(async (req, res) => {
  const snap = await getSnapshot(req.params.symbol, req.query.assetClass);
  res.json({ ...snap, bids: snap.bids.slice(0, 100), asks: snap.asks.slice(0, 100) });
}));

// Steps 3–5: indicators → metrics → scenarios (Agent 1 + Agent 2)
app.post('/api/analyze', wrap(async (req, res) => {
  const { symbol, assetClass, quantity, valueUsd, horizon, feeBps, buyPrice } = req.body || {};
  const snap = await getSnapshot(symbol, assetClass);
  // Either a quantity of units/shares, or a USD amount converted at the displayed price.
  const qty = Number(valueUsd) > 0 ? Number(valueUsd) / snap.lastPrice : quantity;
  const report = analyze(snap, { quantity: qty, horizon, feeBps, buyPrice });
  saveReport(report);
  res.json(withFingerprint(report));
}));

// Compare: sell the same USD amount of several assets → which is easiest to exit?
const USD_QUOTES = ['USD', 'USDT', 'USDC', 'FDUSD', 'TUSD', 'BUSD', 'DAI'];
app.post('/api/compare', wrap(async (req, res) => {
  const { assets, valueUsd, horizon, feeBps } = req.body || {};
  const amount = Number(valueUsd);
  if (!(amount > 0)) return res.status(400).json({ error: 'Enter a positive USD amount to compare.' });
  if (!Array.isArray(assets) || assets.length < 2 || assets.length > 8) {
    return res.status(400).json({ error: 'Choose between 2 and 8 assets to compare.' });
  }
  const rows = await Promise.all(
    assets.map(async (a) => {
      try {
        const snap = await getSnapshot(a.symbol, a.assetClass);
        if (!USD_QUOTES.includes(snap.quote)) throw new Error(`${snap.symbol} is not priced in USD; pick a USD/USDT pair.`);
        const quantity = amount / snap.lastPrice;
        const r = analyze(snap, { quantity, horizon, feeBps }, { withCurve: false });
        const by = Object.fromEntries(r.scenarios.map((s) => [s.key, s]));
        return {
          symbol: r.asset.symbol,
          assetClass: r.asset.assetClass,
          name: a.name || r.asset.name || r.asset.symbol,
          source: r.asset.source,
          sourceLabel: r.asset.sourceLabel,
          modeledDepth: r.asset.depthModel.type !== 'observed-order-book',
          quantity: r.position.quantity,
          price: r.position.displayedPrice,
          score: r.score.value,
          riskClass: r.score.class,
          spreadBps: r.market.spreadBps,
          dailyVolPct: r.market.volatility.dailyPct,
          pctOfDailyVolume: r.positionMetrics.pctOfDailyVolume,
          normal: by.normal.headline,
          volatile: by.volatile.headline,
          stressed: by.stressed.headline,
          unit: r.asset.unit || r.asset.base,
          criticalFlags: r.flags.filter((f) => f.severity === 'critical').map((f) => f.code),
        };
      } catch (err) {
        return { symbol: String(a.symbol).toUpperCase(), assetClass: a.assetClass, name: a.name, error: err.message };
      }
    }),
  );
  const ok = rows.filter((r) => !r.error).sort((x, y) => y.score - x.score);
  res.json({
    valueUsd: amount,
    horizon: HORIZONS[horizon] || HORIZONS.now,
    rows: [...ok, ...rows.filter((r) => r.error)],
    comparedAt: new Date().toISOString(),
  });
}));

// Step 6: AI explanation (Agent 3). Locked once the report is registered on-chain.
app.post('/api/reports/:id/explain', wrap(async (req, res) => {
  const report = findReport(req);
  if (!report) return res.status(404).json({ error: 'Report not found' });
  if (report.registration) return res.status(409).json({ error: 'Report is already registered on-chain and cannot be changed.' });
  report.explanation = await explain(report, { lang: req.body?.lang });
  saveReport(report);
  res.json(withFingerprint(report));
}));

// Grounded Q&A (does not modify the report)
app.post('/api/reports/:id/ask', wrap(async (req, res) => {
  const report = findReport(req);
  if (!report) return res.status(404).json({ error: 'Report not found' });
  res.json(await ask(report, req.body?.question, req.body?.history, req.body?.lang));
}));

// Gemini: talk to it. Natural language → a structured analyze/compare request.
app.post('/api/assistant', wrap(async (req, res) => {
  res.json(await runAssistant(req.body?.message, req.body?.history, req.body?.lang));
}));

// Gemini Vision: screenshot of a broker/exchange app → holdings.
app.post('/api/portfolio/scan', wrap(async (req, res) => {
  res.json(await scanPortfolio(req.body?.image, req.body?.mimeType));
}));

// Whole portfolio through the exit engine, plus a short Gemini summary.
app.post('/api/portfolio/analyze', wrap(async (req, res) => {
  const p = await analyzePortfolio(req.body?.holdings, req.body?.horizon);
  p.summary = await summarizePortfolio(p, req.body?.lang);
  res.json(p);
}));

// Gemini + Google Search grounding: why is this asset moving today?
app.get('/api/news/:symbol', wrap(async (req, res) => {
  res.json(await marketNews(req.params.symbol, req.query.lang));
}));

app.get('/api/reports', (req, res) => res.json(listReports()));

app.get('/api/reports/:id', (req, res) => {
  const report = loadReport(req.params.id);
  if (!report) return res.status(404).json({ error: 'Report not found' });
  res.json(withFingerprint(report));
});

// Step 7: record the on-chain receipt (outside the hash). The browser verifies against the chain itself.
app.post('/api/reports/:id/registration', wrap(async (req, res) => {
  const report = findReport(req);
  if (!report) return res.status(404).json({ error: 'Report not found' });
  const { txHash, chainId, contractAddress, reportHash, submitter, blockNumber } = req.body || {};
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash))) return res.status(400).json({ error: 'Invalid txHash' });
  if (reportHash !== hashReport(report)) return res.status(409).json({ error: 'Registered hash does not match the stored report.' });
  report.registration = {
    network: Number(chainId) === 43114 ? 'Avalanche C-Chain' : 'Avalanche Fuji C-Chain (testnet)',
    chainId: Number(chainId),
    contractAddress,
    txHash,
    blockNumber: blockNumber ?? null,
    submitter: submitter ?? null,
    reportIdBytes32: reportIdToBytes32(report.id),
    reportHash,
    recordedAt: new Date().toISOString(),
  };
  saveReport(report);
  res.json(withFingerprint(report));
}));

// Serve the built frontend in production (npm run build && npm start)
const webDist = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

export default app;

const PORT = Number(process.env.PORT || 8787);
if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
  app.listen(PORT, () => {
    const ai = aiStatus();
    console.log(`LiquidityLens API on http://localhost:${PORT}  |  AI: ${ai.provider} (${ai.model})`);
  });
}
