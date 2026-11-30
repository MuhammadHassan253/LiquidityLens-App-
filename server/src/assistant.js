// "Talk to it": the user types (or says) their position in their own words, in English, Urdu or
// Roman Urdu. Gemini function calling turns it into a structured analyze/compare request that the
// normal engine then runs, so every number still comes from the deterministic engine.
// Without Gemini (no key, or it fails) a small rule-based parser handles the common phrasings.

import { SUPPORTED_ASSETS } from './marketData.js';
import { generate, functionCallOf, textOf, geminiLive, normLang } from './gemini.js';

const HORIZON_KEYS = ['now', '1h', '4h', '24h', '7d'];
const ASSETS = SUPPORTED_ASSETS;
const SYMBOLS = ASSETS.map((a) => a.symbol);
const bySymbol = Object.fromEntries(ASSETS.map((a) => [a.symbol, a]));

// Words people use → our symbol. Used by the fallback parser and to clean up model output.
const ALIASES = {
  'ABC-DEMO': ['abc', 'abc demo', 'demo', 'demo token'],
  TSLA: ['tesla', 'tsla'], NVDA: ['nvidia', 'nvda', 'invidia'], AAPL: ['apple', 'aapl'], MSFT: ['microsoft', 'msft'],
  AMZN: ['amazon', 'amzn'], META: ['meta', 'facebook'], GOOGL: ['google', 'alphabet', 'googl', 'goog'], SPY: ['spy', 's&p', 's&p 500', 'sp500'],
  GOLD: ['gold', 'sona', 'سونا', 'xau'], SILVER: ['silver', 'chandi', 'چاندی', 'xag'], WTI: ['oil', 'crude', 'wti', 'tail', 'تیل'],
  BRENT: ['brent'], NATGAS: ['natural gas', 'natgas', 'gas'], COPPER: ['copper', 'tanba'], PLATINUM: ['platinum'],
  PAXGUSDT: ['paxg', 'pax gold', 'tokenized gold'], GLD: ['gld'], SLV: ['slv'], USO: ['uso'],
  BTCUSDT: ['bitcoin', 'btc', 'بٹ کوائن'], ETHUSDT: ['ethereum', 'eth', 'ether'], AVAXUSDT: ['avalanche', 'avax'],
  SOLUSDT: ['solana', 'sol'], BNBUSDT: ['bnb', 'binance coin'], XRPUSDT: ['xrp', 'ripple'], DOGEUSDT: ['dogecoin', 'doge'],
  LINKUSDT: ['chainlink', 'link'], JOEUSDT: ['joe', 'trader joe'],
};

/** Map anything (ticker, name, "BTC/USDT", "Bitcoin") to a supported symbol, or null. */
export function resolveSymbol(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const up = s.toUpperCase().replace(/[\s/_-]/g, '');
  if (bySymbol[s.toUpperCase()]) return s.toUpperCase();
  if (up === 'ABCDEMO') return 'ABC-DEMO';
  if (bySymbol[`${up}USDT`]) return `${up}USDT`;
  const stripped = up.replace(/(USDT|USDC|USD|BUSD|FDUSD)$/, '');
  if (bySymbol[`${stripped}USDT`]) return `${stripped}USDT`;
  if (bySymbol[stripped]) return stripped;
  const low = s.toLowerCase();
  for (const [sym, words] of Object.entries(ALIASES)) if (words.includes(low)) return sym;
  for (const a of ASSETS) if (a.name.toLowerCase() === low) return a.symbol;
  return null;
}

const ASSET_LINES = ASSETS.map((a) => `${a.symbol}: ${a.name} (${a.assetClass}${a.unit ? `, quantity in ${a.unit}` : ''})`).join('\n');

const SYSTEM = `You are the assistant inside LiquidityLens, an app that shows how much money a person really gets when they sell a holding (after walking the order book), on normal, volatile and stressed market days.
The user describes their position in their own words, in English, Urdu or Roman Urdu. Turn it into ONE function call.

Supported assets (use the exact symbol):
${ASSET_LINES}

Rules:
- One holding with an amount (units, shares, coins, ounces, barrels, or a dollar amount) → call analyze_position.
- Several assets and the user wants to know which is easier/cheaper to sell → call compare_assets.
- "2 BTC" means quantity 2. "$5,000 of Tesla" or "5000 dollars of gold" means value_usd 5000.
- "bought at 60k", "buy price 60000", "kharida 60 hazar pe" → buy_price is the price PER UNIT (60000). If they give a total amount paid, divide it by the quantity.
- Horizon: now (default), 1h, 4h, 24h ("tomorrow", "in a day"), 7d ("this week", "within a week").
- If the asset is not supported or the amount is missing, do NOT call a function: ask one short question in the user's language and list a few supported assets if useful.
- Never give buy/sell/hold advice or price predictions.`;

const TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'analyze_position',
        description: 'Analyze the real exit value of one holding.',
        parameters: {
          type: 'object',
          properties: {
            symbol: { type: 'string', enum: SYMBOLS, description: 'Asset symbol from the supported list' },
            quantity: { type: 'number', description: 'Number of units/shares/coins/ounces/barrels held' },
            value_usd: { type: 'number', description: 'Position size in US dollars, if the user gave dollars instead of units' },
            buy_price: { type: 'number', description: 'Price paid per unit, in USD, if mentioned' },
            horizon: { type: 'string', enum: HORIZON_KEYS, description: 'How soon they need to sell' },
          },
          required: ['symbol'],
        },
      },
      {
        name: 'compare_assets',
        description: 'Compare how easy it is to sell the same dollar amount of 2 to 8 assets.',
        parameters: {
          type: 'object',
          properties: {
            symbols: { type: 'array', items: { type: 'string', enum: SYMBOLS }, description: '2 to 8 asset symbols' },
            value_usd: { type: 'number', description: 'Dollar amount to sell of each asset' },
            horizon: { type: 'string', enum: HORIZON_KEYS },
          },
          required: ['symbols'],
        },
      },
    ],
  },
];

const num = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : undefined);
const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 6 });
const HZ = { en: { now: 'sell now', '1h': 'over 1 hour', '4h': 'over 4 hours', '24h': 'over 1 day', '7d': 'over 1 week' }, ur: { now: 'ابھی بیچنا', '1h': '1 گھنٹے میں', '4h': '4 گھنٹوں میں', '24h': '1 دن میں', '7d': '1 ہفتے میں' } };

function buildIntent(name, args, lang) {
  if (name === 'analyze_position') {
    const symbol = resolveSymbol(args.symbol);
    if (!symbol) return null;
    const a = bySymbol[symbol];
    const quantity = num(args.quantity);
    const valueUsd = quantity ? undefined : num(args.value_usd);
    if (!quantity && !valueUsd) return null;
    const horizon = HORIZON_KEYS.includes(args.horizon) ? args.horizon : 'now';
    const buyPrice = num(args.buy_price);
    const amount = quantity ? `${fmt(quantity)} ${a.unit || (a.assetClass === 'stock' ? 'shares' : symbol.replace(/USDT$/, ''))}` : `$${fmt(valueUsd)}`;
    const reply = lang === 'ur'
      ? `${a.name}: ${amount}${buyPrice ? `، خریداری قیمت $${fmt(buyPrice)}` : ''}، ${HZ.ur[horizon]}۔ تجزیہ ہو رہا ہے…`
      : `${a.name}: ${amount}${buyPrice ? `, bought at $${fmt(buyPrice)}` : ''}, ${HZ.en[horizon]}. Running the analysis…`;
    return {
      action: 'analyze',
      input: { symbol, assetClass: a.assetClass, ...(quantity ? { quantity } : { valueUsd }), ...(buyPrice ? { buyPrice } : {}), horizon, feeBps: 0 },
      reply,
    };
  }
  if (name === 'compare_assets') {
    const symbols = [...new Set((args.symbols || []).map(resolveSymbol).filter(Boolean))].slice(0, 8);
    if (symbols.length < 2) return null;
    const valueUsd = num(args.value_usd) || 10000;
    const horizon = HORIZON_KEYS.includes(args.horizon) ? args.horizon : 'now';
    const names = symbols.map((s) => bySymbol[s].name).join(', ');
    return {
      action: 'compare',
      input: { assets: symbols.map((s) => ({ symbol: s, assetClass: bySymbol[s].assetClass, name: bySymbol[s].name })), valueUsd, horizon, feeBps: 0 },
      reply: lang === 'ur' ? `${names} — ہر ایک کے $${fmt(valueUsd)} کا موازنہ ہو رہا ہے…` : `Comparing $${fmt(valueUsd)} of each: ${names}…`,
    };
  }
  return null;
}

// ---------- rule-based parser (no Gemini) ----------

function parseNumber(s) {
  const m = String(s).toLowerCase().replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*(k|m|thousand|hazar|lakh|million)?$/);
  if (!m) return undefined;
  const mult = { k: 1e3, thousand: 1e3, hazar: 1e3, lakh: 1e5, m: 1e6, million: 1e6 }[m[2]] || 1;
  return Number(m[1]) * mult;
}

export function parseLocally(message) {
  const text = ` ${String(message).toLowerCase().replace(/[؟?!,]/g, (c) => (c === ',' ? ',' : ' '))} `;
  const found = [];
  for (const [sym, words] of Object.entries(ALIASES)) {
    for (const w of [...words, sym.toLowerCase(), sym.replace(/USDT$/, '').toLowerCase()]) {
      const i = text.search(new RegExp(`[\\s$](${w.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')})[\\s.,]`));
      if (i >= 0) { found.push({ sym, i }); break; }
    }
  }
  const symbols = [...new Map(found.sort((a, b) => a.i - b.i).map((f) => [f.sym, f])).keys()];
  if (!symbols.length) return null;

  let horizon = 'now';
  if (/\b(week|7 ?d|hafta|hafte)\b/.test(text)) horizon = '7d';
  else if (/\b(day|24 ?h|tomorrow|kal|din)\b/.test(text)) horizon = '24h';
  else if (/\b(4 ?h|4 hours?)\b/.test(text)) horizon = '4h';
  else if (/\b(1 ?h|an hour|1 hour|one hour|ghanta)\b/.test(text)) horizon = '1h';

  const N = '(\\d[\\d,]*(?:\\.\\d+)?\\s*(?:k|m|thousand|hazar|lakh|million)?)';
  const buy = text.match(new RegExp(`(?:bought|buy price|purchased|paid|kharid\\w*|at|@)\\s*(?:at|for|pe|par)?\\s*\\$?${N}`));
  const buyAfter = text.match(new RegExp(`\\$?${N}\\s*(?:pe|par|per)\\s*kharid`));
  const buyPrice = buy ? parseNumber(buy[1]) : buyAfter ? parseNumber(buyAfter[1]) : undefined;
  const usd = text.match(new RegExp(`\\$\\s*${N}|${N}\\s*(?:usd|dollars?|\\$)`));
  const usdVal = usd ? parseNumber(usd[1] || usd[2]) : undefined;

  if (symbols.length >= 2 && /\b(vs|versus|or|compare|which|ya|kaun)\b/.test(text)) {
    return buildIntent('compare_assets', { symbols, value_usd: usdVal, horizon }, 'en');
  }
  const sym = symbols[0];
  const words = [...ALIASES[sym], sym.toLowerCase(), sym.replace(/USDT$/, '').toLowerCase()].map((w) => w.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')).join('|');
  const qty = text.match(new RegExp(`${N}\\s*(?:units?|shares?|coins?|oz|ounces?|barrels?|tola)?\\s*(?:of\\s+)?(?:${words})\\b`));
  let quantity = qty ? parseNumber(qty[1]) : undefined;
  if (quantity && usd && Math.abs(qty.index - usd.index) <= 2) quantity = undefined;
  return buildIntent('analyze_position', { symbol: sym, quantity, value_usd: quantity ? undefined : usdVal, buy_price: buyPrice, horizon }, 'en');
}

// ---------- public ----------

export async function runAssistant(message, history = [], lang = 'en') {
  const msg = String(message || '').slice(0, 1000).trim();
  lang = normLang(lang);
  if (!msg) {
    const e = new Error('Type what you hold, e.g. "I have 2 BTC bought at 60,000".');
    e.status = 400;
    throw e;
  }
  let fallbackReason = 'Gemini is not configured';
  if (geminiLive()) {
    try {
      const contents = [
        ...history.slice(-6).map((h) => ({ role: h.role === 'user' ? 'user' : 'model', parts: [{ text: String(h.content).slice(0, 600) }] })),
        { role: 'user', parts: [{ text: msg }] },
      ];
      const { response, model } = await generate({
        systemInstruction: { parts: [{ text: SYSTEM + (lang === 'ur' ? '\nThe app is in Urdu mode: ask any question in Urdu.' : '') }] },
        contents,
        tools: TOOLS,
        toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
        generationConfig: { temperature: 0.1, maxOutputTokens: 2048 },
      }, { lite: true });
      const call = functionCallOf(response);
      if (call) {
        const intent = buildIntent(call.name, call.args || {}, lang);
        if (intent) return { ...intent, via: 'gemini', model, functionCall: { name: call.name, args: call.args } };
        return { action: 'reply', reply: lang === 'ur' ? 'مقدار سمجھ نہیں آئی۔ مثال: "میرے پاس 2 BTC ہیں، 60000 پر خریدے"' : 'I could not read the amount. Try: "I have 2 BTC bought at 60,000".', via: 'gemini', model };
      }
      const text = textOf(response);
      if (text) return { action: 'reply', reply: text, via: 'gemini', model };
      fallbackReason = 'Gemini returned an empty answer';
    } catch (err) {
      fallbackReason = err.message;
    }
  }
  const local = parseLocally(msg);
  if (local) return { ...local, via: 'parser', fallbackReason: fallbackReason.slice(0, 200) };
  return {
    action: 'reply',
    via: 'parser',
    fallbackReason: fallbackReason.slice(0, 200),
    reply: 'Tell me the asset and the amount, for example: "I have 2 BTC bought at 60,000" or "$5,000 of Tesla or gold, which is easier to sell?"',
  };
}
