// US stocks & ETFs.
// Real inputs: live price, live bid/ask (IEX via Alpaca), 20-day average daily volume and
// 60-day daily volatility (full-market SIP bars via Alpaca, or Yahoo Finance as a no-key fallback).
//
// No free source publishes the full US order book (Level 2), so the bid ladder is MODELED from those
// real inputs with the square-root market-impact law, assuming an "immediate" sale is worked within
// about 5 minutes of trading. The report labels this clearly (depthModel: 'sqrt-impact').

const ALPACA_DATA = (process.env.ALPACA_DATA_URL || 'https://data.alpaca.markets').replace(/\/$/, '');
const hasAlpaca = () => Boolean(process.env.ALPACA_API_KEY_ID && process.env.ALPACA_API_SECRET_KEY);

export const STOCK_MODEL = {
  impactCoefficientY: 1, // same Y as the horizon model
  immediateWindowFraction: 1 / 78, // 5 minutes out of a 6.5-hour session
  advSessions: 20,
  volSessions: 60,
  levels: 400,
  maxDepthMultipleOfAdv: 2,
  maxQuoteSpreadPct: 2, // quotes wider than this (e.g. stale overnight) are ignored
};

const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(9000) });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { message: text.slice(0, 200) }; }
  if (!res.ok) {
    const err = new Error(body?.message || body?.chart?.error?.description || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

// ---------- Alpaca ----------

async function alpacaSnapshot(symbol) {
  const headers = {
    'APCA-API-KEY-ID': process.env.ALPACA_API_KEY_ID,
    'APCA-API-SECRET-KEY': process.env.ALPACA_API_SECRET_KEY,
  };
  // SIP bars must end >15 minutes ago on the free plan.
  const end = new Date(Date.now() - 16 * 60 * 1000).toISOString();
  const start = new Date(Date.now() - 120 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const [snap, bars] = await Promise.all([
    getJson(`${ALPACA_DATA}/v2/stocks/${encodeURIComponent(symbol)}/snapshot?feed=iex`, headers),
    getJson(`${ALPACA_DATA}/v2/stocks/bars?symbols=${encodeURIComponent(symbol)}&timeframe=1Day&start=${start}&end=${encodeURIComponent(end)}&adjustment=all&feed=sip&limit=1000`, headers),
  ]);
  const list = Array.isArray(bars.bars) ? bars.bars : bars.bars?.[symbol] || [];
  if (!list.length) {
    const e = new Error(`No daily bars for ${symbol}. Is it a US-listed stock or ETF?`);
    e.status = 400;
    throw e;
  }
  const q = snap.latestQuote || {};
  const t = snap.latestTrade || {};
  const lastClose = list[list.length - 1].c;
  return {
    provider: 'alpaca',
    lastPrice: num(t.p) || num(snap.dailyBar?.c) || lastClose,
    lastTradeTime: t.t || null,
    bid: num(q.bp),
    ask: num(q.ap),
    quoteTime: q.t || null,
    quoteVenue: 'IEX',
    dailyCloses: list.map((b) => num(b.c)),
    dailyVolumes: list.map((b) => num(b.v)),
    dayHigh: num(snap.dailyBar?.h) || num(list[list.length - 1].h),
    dayLow: num(snap.dailyBar?.l) || num(list[list.length - 1].l),
    prevClose: num(snap.prevDailyBar?.c) || num(list[list.length - 2]?.c),
    trades: num(snap.dailyBar?.n),
  };
}

// ---------- Yahoo Finance (no key; unofficial public chart endpoint) ----------

async function yahooSnapshot(symbol) {
  const url = `${(process.env.YAHOO_CHART_URL || 'https://query1.finance.yahoo.com').replace(/\/$/, '')}/v8/finance/chart/${encodeURIComponent(symbol.replace('.', '-'))}?range=6mo&interval=1d&includePrePost=false`;
  const body = await getJson(url, { 'User-Agent': 'Mozilla/5.0 LiquidityLens/1.0', Accept: 'application/json' });
  const r = body?.chart?.result?.[0];
  if (!r) {
    const e = new Error(body?.chart?.error?.description || `Yahoo has no data for ${symbol}`);
    e.status = 400;
    throw e;
  }
  const qd = r.indicators?.quote?.[0] || {};
  const rows = (r.timestamp || [])
    .map((ts, i) => ({ c: qd.close?.[i], v: qd.volume?.[i], h: qd.high?.[i], l: qd.low?.[i] }))
    .filter((x) => x.c > 0 && x.v >= 0);
  if (rows.length < 10) {
    const e = new Error(`Not enough price history for ${symbol}.`);
    e.status = 400;
    throw e;
  }
  const m = r.meta || {};
  return {
    provider: 'yahoo',
    lastPrice: num(m.regularMarketPrice) || rows[rows.length - 1].c,
    lastTradeTime: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null,
    bid: 0,
    ask: 0,
    quoteTime: null,
    quoteVenue: null,
    dailyCloses: rows.map((x) => x.c),
    dailyVolumes: rows.map((x) => x.v),
    dayHigh: num(m.regularMarketDayHigh) || rows[rows.length - 1].h,
    dayLow: num(m.regularMarketDayLow) || rows[rows.length - 1].l,
    prevClose: num(m.chartPreviousClose) || rows[rows.length - 2].c,
    trades: 0,
    name: m.longName || m.shortName || null,
  };
}

// ---------- modeled book ----------

function estimatedSpreadBps(advDollar) {
  if (advDollar >= 1e9) return 1;
  if (advDollar >= 1e8) return 3;
  if (advDollar >= 1e7) return 10;
  if (advDollar >= 1e6) return 30;
  return 80;
}

/**
 * Bid ladder from the square-root law. Marginal price distance below best bid for cumulative size q:
 *   m(q) = 1.5 · Y · σ_daily · √(q / (ADV · w))
 * so the AVERAGE discount for selling Q immediately is Y · σ_daily · √(Q / (ADV · w)), w = 5 min / session.
 */
export function modeledBids(bestBid, adv, dailyVol) {
  const { impactCoefficientY: Y, immediateWindowFraction: w, levels, maxDepthMultipleOfAdv } = STOCK_MODEL;
  const k = 1.5 * Y * dailyVol / Math.sqrt(adv * w);
  const qMin = Math.max(adv * 1e-7, 1);
  const qMax = adv * maxDepthMultipleOfAdv;
  // Level 0 sits exactly at the live best bid; deeper levels follow the square-root curve.
  const bids = [[bestBid, qMin]];
  let prev = qMin;
  for (let i = 1; i < levels; i++) {
    const q = qMin * (qMax / qMin) ** (i / (levels - 1));
    const discount = Math.min(k * Math.sqrt(q), 0.95);
    bids.push([bestBid * (1 - discount), q - prev]);
    prev = q;
  }
  return bids;
}

function modeledAsks(bestAsk, adv) {
  // Asks only matter for the spread display; a short flat ladder is enough.
  return Array.from({ length: 20 }, (_, i) => [bestAsk * (1 + i * 0.0005), adv * 0.0005]);
}

// Commodity futures (front month, via Yahoo). Quantity is entered in the physical unit
// (ounces, barrels…); exchange volume is in contracts, so it is scaled by the contract size.
export const FUTURES = {
  GOLD: { yahoo: 'GC=F', name: 'Gold', unit: 'oz', contract: 100, venue: 'COMEX gold futures' },
  SILVER: { yahoo: 'SI=F', name: 'Silver', unit: 'oz', contract: 5000, venue: 'COMEX silver futures' },
  PLATINUM: { yahoo: 'PL=F', name: 'Platinum', unit: 'oz', contract: 50, venue: 'NYMEX platinum futures' },
  COPPER: { yahoo: 'HG=F', name: 'Copper', unit: 'lb', contract: 25000, venue: 'COMEX copper futures' },
  WTI: { yahoo: 'CL=F', name: 'Crude oil (WTI)', unit: 'barrels', contract: 1000, venue: 'NYMEX WTI crude futures' },
  BRENT: { yahoo: 'BZ=F', name: 'Crude oil (Brent)', unit: 'barrels', contract: 1000, venue: 'ICE Brent crude futures' },
  NATGAS: { yahoo: 'NG=F', name: 'Natural gas', unit: 'MMBtu', contract: 10000, venue: 'NYMEX natural gas futures' },
};

export async function fetchFuturesSnapshot(symbol) {
  const def = FUTURES[symbol];
  if (!def) {
    const e = new Error(`Unknown commodity "${symbol}". Choose one of: ${Object.keys(FUTURES).join(', ')}.`);
    e.status = 400;
    throw e;
  }
  const raw = await yahooSnapshot(def.yahoo);
  raw.dailyVolumes = raw.dailyVolumes.map((v) => v * def.contract); // contracts → ounces / barrels
  raw.name = def.name;
  return buildModeledSnapshot(symbol, raw, {
    assetClass: 'commodity',
    unit: def.unit,
    providerLabel: `Yahoo Finance, ${def.venue} (front month, delayed about 10 minutes)`,
    contract: def.contract,
  });
}

export async function fetchStockSnapshot(symbol) {
  let raw;
  let fallbackNote = null;
  if (hasAlpaca()) {
    try {
      raw = await alpacaSnapshot(symbol);
    } catch (err) {
      if (err.status === 400 || err.status === 404 || err.status === 422) throw err;
      fallbackNote = `Alpaca failed (${err.message}); used Yahoo Finance`;
      raw = await yahooSnapshot(symbol);
    }
  } else {
    raw = await yahooSnapshot(symbol);
  }
  return buildModeledSnapshot(symbol, raw, {
    assetClass: 'stock',
    unit: 'shares',
    providerLabel: raw.provider === 'alpaca' ? 'Alpaca (IEX live quote, full-market daily bars)' : 'Yahoo Finance',
    fallbackNote,
  });
}

function buildModeledSnapshot(symbol, raw, opts) {
  const closes = raw.dailyCloses.slice(-(STOCK_MODEL.volSessions + 1));
  const rets = [];
  for (let i = 1; i < closes.length; i++) if (closes[i] > 0 && closes[i - 1] > 0) rets.push(Math.log(closes[i] / closes[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / Math.max(rets.length, 1);
  const dailyVol = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(rets.length - 1, 1)) || 0.02;

  const vols = raw.dailyVolumes.slice(-STOCK_MODEL.advSessions).filter((v) => v > 0);
  const adv = vols.reduce((a, b) => a + b, 0) / Math.max(vols.length, 1);
  if (!(adv > 0)) {
    const e = new Error(`No trading volume found for ${symbol}.`);
    e.status = 400;
    throw e;
  }
  const price = raw.lastPrice;

  const quoteOk =
    raw.bid > 0 && raw.ask > raw.bid && ((raw.ask - raw.bid) / ((raw.ask + raw.bid) / 2)) * 100 <= STOCK_MODEL.maxQuoteSpreadPct;
  let bestBid;
  let bestAsk;
  let spreadSource;
  if (quoteOk) {
    bestBid = raw.bid;
    bestAsk = raw.ask;
    spreadSource = `live ${raw.quoteVenue} quote`;
  } else {
    const bps = estimatedSpreadBps(adv * price);
    bestBid = price * (1 - bps / 20000);
    bestAsk = price * (1 + bps / 20000);
    spreadSource = `estimated (${bps} bps for this liquidity tier; no usable live quote)`;
  }

  const quoteAgeMin = raw.quoteTime ? (Date.now() - new Date(raw.quoteTime).getTime()) / 60000 : null;
  const tradeAgeMin = raw.lastTradeTime ? (Date.now() - new Date(raw.lastTradeTime).getTime()) / 60000 : null;
  const marketLikelyClosed = (quoteAgeMin ?? tradeAgeMin ?? 0) > 30;

  const sourceLabel = [
    opts.providerLabel,
    'order book modeled from real volume and volatility (square-root impact)',
    marketLikelyClosed && raw.lastTradeTime ? `market closed, last trade ${new Date(raw.lastTradeTime).toUTCString()}` : null,
    opts.fallbackNote,
  ].filter(Boolean).join('; ');

  return {
    symbol,
    base: opts.assetClass === 'stock' ? symbol : opts.unit,
    unit: opts.unit,
    contractSize: opts.contract || null,
    quote: 'USD',
    assetClass: opts.assetClass,
    name: raw.name || null,
    source: raw.provider,
    sourceLabel,
    fetchedAt: new Date().toISOString(),
    lastPrice: price,
    bestBid,
    bestAsk,
    volume24hBase: adv,
    volume24hQuote: adv * price,
    volumeBasis: `${vols.length}-session average daily volume`,
    // (for futures this is front-month contracts × contract size)
    priceChangePct24h: raw.prevClose > 0 ? ((price - raw.prevClose) / raw.prevClose) * 100 : 0,
    high24h: raw.dayHigh,
    low24h: raw.dayLow,
    trades24h: raw.trades,
    bids: modeledBids(bestBid, adv, dailyVol),
    asks: modeledAsks(bestAsk, adv),
    closes: closes,
    returnsPerDay: 1,
    tradingDaysPerYear: 252,
    depthModel: {
      type: 'sqrt-impact',
      impactCoefficientY: STOCK_MODEL.impactCoefficientY,
      immediateWindowMinutes: 5,
      dailyVolPct: dailyVol * 100,
      adv,
      spreadSource,
      marketLikelyClosed,
    },
  };
}
