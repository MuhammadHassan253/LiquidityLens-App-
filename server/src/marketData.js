// Market data sourcing.
// One reliable source (Binance public REST, no API key) + a clearly labeled demo asset.
// Every successful live snapshot is cached to disk, so if venue Wi-Fi drops during the demo
// the app falls back to the last real snapshot and labels it "cached".

import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from './env.js';
import { fetchStockSnapshot, fetchFuturesSnapshot, FUTURES } from './stockData.js';

const CACHE_DIR = path.join(DATA_ROOT, 'cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });

// data-api.binance.vision is Binance's public market-data mirror (works where api.binance.com is geo-restricted).
const BINANCE_HOSTS = (process.env.BINANCE_HOSTS || 'https://data-api.binance.vision,https://api.binance.com')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const QUOTES = ['USDT', 'USDC', 'FDUSD', 'TUSD', 'BUSD', 'DAI', 'BTC', 'ETH', 'BNB', 'EUR', 'TRY', 'BRL'];

export const SUPPORTED_ASSETS = [
  { symbol: 'ABC-DEMO', name: 'ABC Token (demo data)', assetClass: 'demo', source: 'demo', note: 'Reproduces the proposal example: 1,000 ABC at $10' },
  { symbol: 'TSLA', name: 'Tesla', assetClass: 'stock' },
  { symbol: 'NVDA', name: 'NVIDIA', assetClass: 'stock' },
  { symbol: 'AAPL', name: 'Apple', assetClass: 'stock' },
  { symbol: 'MSFT', name: 'Microsoft', assetClass: 'stock' },
  { symbol: 'AMZN', name: 'Amazon', assetClass: 'stock' },
  { symbol: 'META', name: 'Meta Platforms', assetClass: 'stock' },
  { symbol: 'GOOGL', name: 'Alphabet (Google)', assetClass: 'stock' },
  { symbol: 'SPY', name: 'S&P 500 ETF (SPY)', assetClass: 'stock' },
  { symbol: 'GOLD', name: 'Gold', assetClass: 'commodity', unit: 'oz', note: 'COMEX futures via Yahoo, delayed about 10 minutes. Enter ounces or USD.' },
  { symbol: 'SILVER', name: 'Silver', assetClass: 'commodity', unit: 'oz', note: 'COMEX futures via Yahoo, delayed about 10 minutes.' },
  { symbol: 'WTI', name: 'Crude oil (WTI)', assetClass: 'commodity', unit: 'barrels', note: 'NYMEX futures via Yahoo, delayed about 10 minutes.' },
  { symbol: 'BRENT', name: 'Crude oil (Brent)', assetClass: 'commodity', unit: 'barrels', note: 'ICE futures via Yahoo, delayed about 10 minutes.' },
  { symbol: 'NATGAS', name: 'Natural gas', assetClass: 'commodity', unit: 'MMBtu', note: 'NYMEX futures via Yahoo, delayed about 10 minutes.' },
  { symbol: 'COPPER', name: 'Copper', assetClass: 'commodity', unit: 'lb', note: 'COMEX futures via Yahoo, delayed about 10 minutes.' },
  { symbol: 'PLATINUM', name: 'Platinum', assetClass: 'commodity', unit: 'oz', note: 'NYMEX futures via Yahoo, delayed about 10 minutes.' },
  { symbol: 'PAXGUSDT', name: 'Tokenized gold (PAXG)', assetClass: 'crypto', note: 'One PAXG token = one troy ounce of gold. Live Binance order book.' },
  { symbol: 'GLD', name: 'Gold ETF (GLD)', assetClass: 'stock' },
  { symbol: 'SLV', name: 'Silver ETF (SLV)', assetClass: 'stock' },
  { symbol: 'USO', name: 'Oil ETF (USO)', assetClass: 'stock' },
  { symbol: 'BTCUSDT', name: 'Bitcoin', assetClass: 'crypto' },
  { symbol: 'ETHUSDT', name: 'Ethereum', assetClass: 'crypto' },
  { symbol: 'AVAXUSDT', name: 'Avalanche (AVAX)', assetClass: 'crypto' },
  { symbol: 'SOLUSDT', name: 'Solana', assetClass: 'crypto' },
  { symbol: 'BNBUSDT', name: 'BNB', assetClass: 'crypto' },
  { symbol: 'XRPUSDT', name: 'XRP', assetClass: 'crypto' },
  { symbol: 'DOGEUSDT', name: 'Dogecoin', assetClass: 'crypto' },
  { symbol: 'LINKUSDT', name: 'Chainlink', assetClass: 'crypto' },
  { symbol: 'JOEUSDT', name: 'Trader Joe (thinner market)', assetClass: 'crypto' },
];

export function splitSymbol(symbol) {
  if (symbol === 'ABC-DEMO') return { base: 'ABC', quote: 'USD' };
  for (const q of QUOTES) {
    if (symbol.endsWith(q) && symbol.length > q.length) return { base: symbol.slice(0, -q.length), quote: q };
  }
  return { base: symbol, quote: '?' };
}

async function fetchJson(pathAndQuery) {
  let lastErr;
  for (const host of BINANCE_HOSTS) {
    try {
      const res = await fetch(host + pathAndQuery, { signal: AbortSignal.timeout(8000) });
      const body = await res.text();
      if (!res.ok) {
        let msg = body;
        try { msg = JSON.parse(body).msg || body; } catch { /* keep text */ }
        const err = new Error(`Binance ${res.status}: ${msg}`);
        err.status = res.status;
        // 400 = bad symbol: no point trying another host
        if (res.status === 400) throw err;
        lastErr = err;
        continue;
      }
      return JSON.parse(body);
    } catch (e) {
      if (e.status === 400) throw e;
      lastErr = e;
    }
  }
  throw lastErr || new Error('Binance unreachable');
}

function num(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}

export async function fetchBinanceSnapshot(symbol) {
  const [ticker, depth, klines] = await Promise.all([
    fetchJson(`/api/v3/ticker/24hr?symbol=${symbol}`),
    fetchJson(`/api/v3/depth?symbol=${symbol}&limit=5000`),
    fetchJson(`/api/v3/klines?symbol=${symbol}&interval=1h&limit=168`),
  ]);
  const bids = depth.bids.map(([p, q]) => [num(p), num(q)]).filter(([p, q]) => p > 0 && q > 0);
  const asks = depth.asks.map(([p, q]) => [num(p), num(q)]).filter(([p, q]) => p > 0 && q > 0);
  if (!bids.length || !asks.length) throw new Error(`Order book for ${symbol} is empty`);

  const { base, quote } = splitSymbol(symbol);
  return {
    symbol,
    base,
    quote,
    source: 'binance',
    sourceLabel: 'Binance spot (live public API)',
    fetchedAt: new Date().toISOString(),
    lastPrice: num(ticker.lastPrice),
    bestBid: bids[0][0],
    bestAsk: asks[0][0],
    volume24hBase: num(ticker.volume),
    volume24hQuote: num(ticker.quoteVolume),
    priceChangePct24h: num(ticker.priceChangePercent),
    high24h: num(ticker.highPrice),
    low24h: num(ticker.lowPrice),
    trades24h: num(ticker.count),
    bids,
    asks,
    closes: klines.map((k) => num(k[4])),
    hourlyVolumes: klines.map((k) => num(k[5])),
    assetClass: 'crypto',
    returnsPerDay: 24,
    tradingDaysPerYear: 365,
    volumeBasis: '24h volume',
  };
}

// ---------- Demo asset (clearly labeled, deterministic) ----------

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function demoSnapshot() {
  // Bid book tuned so selling exactly 1,000 ABC walks down to $9,165 total (the proposal's example).
  const bids = [
    [9.98, 100], [9.95, 60], [9.9, 90], [9.82, 50], [9.7, 40], [9.55, 80], [9.35, 140],
    [9.1, 80], [8.8, 110], [8.45, 80], [8.05, 140], [7.6, 70], [7.1, 150], [6.5, 200],
    [5.8, 300], [5.0, 500], [4.0, 800],
  ];
  const asks = [
    [10.02, 90], [10.06, 70], [10.12, 110], [10.25, 150], [10.45, 200], [10.8, 300], [11.3, 500],
  ];
  // 168 hourly closes, deterministic random walk with ~1.8% hourly moves, ending at $10.00
  const rnd = seededRandom(42);
  const rets = [];
  for (let i = 0; i < 167; i++) {
    // Box–Muller
    const u = Math.max(rnd(), 1e-9);
    const v = rnd();
    rets.push(0.018 * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v));
  }
  const closes = [10];
  for (let i = rets.length - 1; i >= 0; i--) closes.unshift(closes[0] / Math.exp(rets[i]));
  return {
    symbol: 'ABC-DEMO',
    base: 'ABC',
    quote: 'USD',
    source: 'demo',
    sourceLabel: 'illustrative demo data (not a live quote)',
    fetchedAt: new Date().toISOString(),
    lastPrice: 10,
    bestBid: bids[0][0],
    bestAsk: asks[0][0],
    volume24hBase: 12000,
    volume24hQuote: 120000,
    priceChangePct24h: -3.2,
    high24h: 10.6,
    low24h: 9.7,
    trades24h: 850,
    bids,
    asks,
    closes: closes.map((c) => Math.round(c * 10000) / 10000),
    hourlyVolumes: closes.map(() => 500),
    assetClass: 'demo',
    returnsPerDay: 24,
    tradingDaysPerYear: 365,
    volumeBasis: '24h volume',
  };
}

// ---------- Public entry point ----------

function cachePath(symbol, assetClass) {
  return path.join(CACHE_DIR, `${assetClass}-${symbol.replace(/[^A-Z0-9.-]/g, '')}.json`);
}

/** Decide stock vs crypto when the caller did not say. */
export function inferAssetClass(symbol) {
  if (symbol === 'ABC-DEMO') return 'demo';
  const known = SUPPORTED_ASSETS.find((a) => a.symbol === symbol);
  if (known) return known.assetClass;
  if (QUOTES.some((q) => symbol.endsWith(q) && symbol.length > q.length + 1)) return 'crypto';
  return 'stock';
}

export async function getSnapshot(rawSymbol, rawClass) {
  const symbol = String(rawSymbol || '').toUpperCase().trim();
  const assetClass = ['stock', 'crypto', 'demo', 'commodity'].includes(rawClass) ? rawClass : inferAssetClass(symbol);
  if (assetClass === 'commodity' && !FUTURES[symbol]) {
    const e = new Error(`Unknown commodity "${symbol}". Choose one of: ${Object.keys(FUTURES).join(', ')}.`);
    e.status = 400;
    throw e;
  }
  const valid = assetClass === 'commodity' || assetClass === 'stock' ? /^[A-Z]{1,6}([.-][A-Z]{1,2})?$/.test(symbol) : /^[A-Z0-9-]{3,20}$/.test(symbol);
  if (!valid) {
    const e = new Error(
      assetClass === 'stock'
        ? 'Invalid stock ticker. Use a US ticker like TSLA, NVDA or BRK.B.'
        : 'Invalid symbol. Use a Binance spot pair like AVAXUSDT, or ABC-DEMO.',
    );
    e.status = 400;
    throw e;
  }
  if (symbol === 'ABC-DEMO') return demoSnapshot();

  const file = cachePath(symbol, assetClass);
  try {
    const snap =
      assetClass === 'commodity'
        ? await fetchFuturesSnapshot(symbol)
        : assetClass === 'stock'
          ? await fetchStockSnapshot(symbol)
          : await fetchBinanceSnapshot(symbol);
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(snap));
    } catch {
      /* cache is best-effort */
    }
    return snap;
  } catch (err) {
    if (err.status === 400 || err.status === 404 || err.status === 422) {
      const e = new Error(
        assetClass === 'stock' || assetClass === 'commodity'
          ? `No market data for "${symbol}" (${err.message}).`
          : `Binance does not list "${symbol}" as a spot pair (${err.message}).`,
      );
      e.status = 400;
      throw e;
    }
    if (fs.existsSync(file)) {
      const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
      return {
        ...cached,
        source: `${cached.source}-cache`,
        sourceLabel: `Cached snapshot from ${cached.fetchedAt} (live fetch failed: ${err.message}). ${cached.sourceLabel}`,
      };
    }
    const where = assetClass === 'crypto' ? 'Binance' : 'the market data provider';
    const e = new Error(`Could not reach ${where} (${err.message}) and no cached snapshot exists for ${symbol}. Try ABC-DEMO.`);
    e.status = 502;
    throw e;
  }
}
