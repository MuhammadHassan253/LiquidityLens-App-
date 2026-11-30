// "Screenshot to portfolio": Gemini Vision reads a screenshot of a broker or exchange app
// (Binance, Robinhood, a Pakistani broker…) and returns the holdings as structured JSON.
// We map them to supported assets, run the normal exit engine on each, and Gemini writes a
// short grounded summary of the whole portfolio.

import { getSnapshot, SUPPORTED_ASSETS } from './marketData.js';
import { analyze } from './engine.js';
import { resolveSymbol } from './assistant.js';
import { generate, textOf, parseJson, geminiLive, langRule, normLang, GeminiUnavailable } from './gemini.js';
import { groundingCheck } from './explainer.js';

const bySymbol = Object.fromEntries(SUPPORTED_ASSETS.map((a) => [a.symbol, a]));
const USD_QUOTES = ['USD', 'USDT', 'USDC', 'FDUSD', 'TUSD', 'BUSD', 'DAI'];
const MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'];

const SCAN_PROMPT = `This is a screenshot of someone's trading, brokerage or crypto wallet app.
List every holding (position) you can see. For each one give:
- name: the asset name as shown
- ticker: its ticker symbol (e.g. BTC, ETH, TSLA, NVDA, GOLD, XAU, AVAX)
- quantity: how many units/shares/coins are held (a number, no commas)
- buy_price: the price paid PER UNIT in USD. Apps label it in many ways: "Avg. buy", "Avg. buy price", "Avg cost",
  "Average price", "Avg. price", "Entry price", "Cost price", "Cost basis" (per unit), "Bought at", "Purchase price".
  It is often small grey text under the amount. ALWAYS fill it when any such number is visible; omit only if there is none.
- value_usd: the current value in USD, only if visible (else omit)
Ignore cash balances, totals rows and watchlist items that are not held. If you cannot see any holdings, return an empty list.
Also give source_app: the app name if recognizable, else "unknown".`;

const SCAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    source_app: { type: 'STRING' },
    holdings: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          ticker: { type: 'STRING' },
          quantity: { type: 'NUMBER' },
          buy_price: { type: 'NUMBER', description: 'Average buy / cost / entry price per unit in USD, e.g. the number after "Avg. buy"' },
          value_usd: { type: 'NUMBER' },
        },
        required: ['ticker'],
      },
    },
  },
  required: ['holdings'],
};

const pos = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : undefined);

export async function scanPortfolio(imageBase64, mimeType) {
  if (!geminiLive()) throw new GeminiUnavailable('Reading screenshots needs Gemini. Add GEMINI_API_KEY to the server environment.');
  const data = String(imageBase64 || '').replace(/^data:[^;]+;base64,/, '');
  if (!data || data.length < 100) throw Object.assign(new Error('No image received.'), { status: 400 });
  if (data.length > 6_000_000) throw Object.assign(new Error('Image is too large. Use a screenshot under 4 MB.'), { status: 413 });
  const mt = MIME.includes(mimeType) ? mimeType : 'image/jpeg';

  const { response, model } = await generate({
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mt, data } }, { text: SCAN_PROMPT }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 6000, responseMimeType: 'application/json', responseSchema: SCAN_SCHEMA },
  }, { timeoutMs: 25000, lite: true });
  const parsed = parseJson(textOf(response));

  // Second, focused pass: a fast model sometimes skips the small "Avg. buy" text.
  const list = (parsed.holdings || []).filter((h) => h.ticker);
  if (list.length && list.every((h) => !(Number(h.buy_price) > 0))) {
    try {
      const tickers = list.map((h) => String(h.ticker).toUpperCase());
      const r = await generate({
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mt, data } }, { text: `Look only for the BUY PRICE per unit of these holdings in the screenshot: ${tickers.join(', ')}.
It may be labelled "Avg. buy", "Avg. buy price", "Avg cost", "Average price", "Entry price", "Cost price", "Bought at" or similar, often in small grey text next to or under the amount.
Return JSON like {"prices": {"BTC": 85500, "ETH": 3100}}. Use null for a ticker whose buy price is not shown. Numbers only, no $ or commas.` }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 3000, responseMimeType: 'application/json' },
      }, { timeoutMs: 25000 });
      const prices = parseJson(textOf(r.response)).prices || {};
      for (const h of list) {
        const v = Number(prices[String(h.ticker).toUpperCase()]);
        if (v > 0) h.buy_price = v;
      }
    } catch (err) {
      console.warn(`[vision] buy-price pass failed: ${err.message.slice(0, 120)}`);
    }
  }

  const holdings = (parsed.holdings || []).slice(0, 20).map((h) => {
    const symbol = resolveSymbol(h.ticker) || resolveSymbol(h.name);
    const asset = symbol ? bySymbol[symbol] : null;
    return {
      name: String(h.name || h.ticker || '').slice(0, 60),
      ticker: String(h.ticker || '').slice(0, 20).toUpperCase(),
      symbol: symbol || null,
      assetClass: asset?.assetClass || null,
      supported: Boolean(asset),
      quantity: pos(h.quantity),
      buyPrice: pos(h.buy_price),
      valueUsd: pos(h.value_usd),
    };
  });
  return { sourceApp: String(parsed.source_app || 'unknown').slice(0, 40), holdings, model };
}

export async function analyzePortfolio(holdings, horizon = 'now') {
  if (!Array.isArray(holdings) || !holdings.length) throw Object.assign(new Error('Add at least one holding.'), { status: 400 });
  if (holdings.length > 12) throw Object.assign(new Error('Up to 12 holdings at a time.'), { status: 400 });

  const rows = await Promise.all(holdings.map(async (h) => {
    const symbol = resolveSymbol(h.symbol);
    try {
      if (!symbol) throw new Error(`${h.symbol || h.ticker || 'This asset'} is not supported yet.`);
      const snap = await getSnapshot(symbol, h.assetClass || bySymbol[symbol].assetClass);
      if (!USD_QUOTES.includes(snap.quote)) throw new Error(`${symbol} is not priced in USD.`);
      const quantity = pos(h.quantity) || (pos(h.valueUsd) ? Number(h.valueUsd) / snap.lastPrice : undefined);
      if (!quantity) throw new Error('Enter a quantity.');
      const r = analyze(snap, { quantity, horizon, feeBps: 0, buyPrice: pos(h.buyPrice) }, { withCurve: false });
      const by = Object.fromEntries(r.scenarios.map((s) => [s.key, s.headline]));
      return {
        symbol: r.asset.symbol,
        assetClass: r.asset.assetClass,
        name: bySymbol[symbol]?.name || r.asset.symbol,
        quantity: r.position.quantity,
        price: r.position.displayedPrice,
        displayedValue: r.position.displayedValue,
        normal: { netProceeds: by.normal.netProceeds, costAbs: by.normal.costAbs, costPct: by.normal.costPct },
        stressed: { netProceeds: by.stressed.netProceeds, costAbs: by.stressed.costAbs, costPct: by.stressed.costPct },
        score: r.score.value,
        riskClass: r.score.class,
        buyPrice: r.position.buyPrice ?? null,
        pnl: r.pnl ? { costBasis: r.pnl.costBasis, paper: r.pnl.paper.pnlAbs, real: r.pnl.byScenario.normal.pnlAbs, turnsToLoss: !!r.pnl.profitTurnsToLoss } : null,
        source: r.asset.sourceLabel,
      };
    } catch (err) {
      return { symbol: symbol || String(h.symbol || h.ticker || '?').toUpperCase(), name: h.name || symbol, error: err.message };
    }
  }));

  const ok = rows.filter((r) => !r.error);
  const sum = (f) => ok.reduce((a, r) => a + (f(r) || 0), 0);
  const round = (x) => Math.round(x * 100) / 100;
  const displayed = sum((r) => r.displayedValue);
  const real = sum((r) => r.normal.netProceeds);
  const stressed = sum((r) => r.stressed.netProceeds);
  const withPnl = ok.filter((r) => r.pnl);
  const totals = {
    holdings: ok.length,
    displayedValue: round(displayed),
    realValue: round(real),
    hiddenCost: round(displayed - real),
    hiddenCostPct: displayed ? round(((displayed - real) / displayed) * 100) : 0,
    stressedValue: round(stressed),
    stressedCostPct: displayed ? round(((displayed - stressed) / displayed) * 100) : 0,
    ...(withPnl.length
      ? { costBasis: round(sum((r) => r.pnl?.costBasis)), paperPnl: round(sum((r) => r.pnl?.paper)), realPnl: round(sum((r) => r.pnl?.real)) }
      : {}),
  };
  const hardest = [...ok].sort((a, b) => b.normal.costPct - a.normal.costPct)[0] || null;
  return {
    horizon,
    rows: [...ok.sort((a, b) => b.displayedValue - a.displayedValue), ...rows.filter((r) => r.error)],
    totals,
    hardest: hardest ? { symbol: hardest.symbol, name: hardest.name, costPct: hardest.normal.costPct } : null,
    analyzedAt: new Date().toISOString(),
  };
}

const usd = (x) => `$${Number(x).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

function ruleSummary(p, lang) {
  const t = p.totals;
  if (lang === 'ur') {
    return {
      headline: `اسکرین پر ${usd(t.displayedValue)}، مگر بیچنے پر تقریباً ${usd(t.realValue)} ملیں گے۔`,
      points: [
        `چھپی ہوئی لاگت ${usd(t.hiddenCost)} (${t.hiddenCostPct}%) ہے۔`,
        `خراب دن پر یہ رقم ${usd(t.stressedValue)} رہ جاتی ہے۔`,
        p.hardest ? `سب سے مشکل ${p.hardest.name} ہے: ${p.hardest.costPct.toFixed(2)}% لاگت۔` : 'تمام ہولڈنگز آسانی سے بکتی ہیں۔',
      ],
    };
  }
  return {
    headline: `Your screen shows ${usd(t.displayedValue)}, but selling everything now gives about ${usd(t.realValue)}.`,
    points: [
      `The hidden cost is ${usd(t.hiddenCost)} (${t.hiddenCostPct}%) on a normal day.`,
      `On a stressed day you would get ${usd(t.stressedValue)}.`,
      p.hardest ? `Hardest to sell: ${p.hardest.name}, costing ${p.hardest.costPct.toFixed(2)}% of its value.` : 'All holdings are easy to sell.',
    ],
  };
}

export async function summarizePortfolio(portfolio, lang = 'en') {
  lang = normLang(lang);
  const facts = { totals: portfolio.totals, hardest: portfolio.hardest, rows: portfolio.rows.filter((r) => !r.error) };
  let content = null;
  let via = 'rule-based';
  let model = null;
  if (geminiLive() && facts.rows.length) {
    try {
      const res = await generate({
        systemInstruction: { parts: [{ text: `You explain a portfolio exit analysis to a non-expert. Use ONLY numbers from the JSON, written as money with $ and commas rounded to whole dollars (e.g. $169,990) and percentages with 2 decimals. No buy/sell/hold advice, no price predictions. ${langRule(lang)}
Return JSON: {"headline": "one sentence: shown value vs what they really get", "points": ["exactly 3 short bullets: hidden cost, stressed day, hardest holding to sell; mention profit/loss after costs if totals.realPnl exists"]}` }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(facts) }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 2500, responseMimeType: 'application/json' },
      }, { lite: true });
      const j = parseJson(textOf(res.response));
      if (j.headline && Array.isArray(j.points)) {
        content = { headline: String(j.headline), points: j.points.slice(0, 4).map(String) };
        via = 'gemini';
        model = res.model;
      }
    } catch { /* fall through to the template */ }
  }
  if (!content) content = ruleSummary(portfolio, lang);
  const grounding = groundingCheck([content.headline, ...content.points].join('\n'), facts);
  if (via === 'gemini' && !grounding.passed) {
    content = ruleSummary(portfolio, lang);
    via = 'rule-based';
  }
  return { ...content, via, model, lang, grounding: groundingCheck([content.headline, ...content.points].join('\n'), facts) };
}
