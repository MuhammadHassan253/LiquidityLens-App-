// Agent 3 — Financial Explainer.
// Turns the deterministic report into plain language and answers questions grounded in it.
// Provider-agnostic (Anthropic, OpenAI or any OpenAI-compatible API such as Groq, Gemini).
// If no key is configured or the call fails, a rule-based explainer produces the same structure,
// so the demo never breaks. A grounding check traces every number the AI writes back to the report.

import { generate, textOf } from './gemini.js';

const PROVIDER = (process.env.AI_PROVIDER || autoProvider()).toLowerCase();

function autoProvider() {
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (process.env.OPENAI_API_KEY) return 'openai';
  if (process.env.GEMINI_API_KEY) return 'gemini';
  return 'none';
}

const DEFAULT_MODELS = { anthropic: 'claude-sonnet-5-5', openai: 'gpt-4o-mini', gemini: 'gemini-2.5-flash' };
const MODEL = process.env.AI_MODEL || DEFAULT_MODELS[PROVIDER] || 'rule-based';

export function aiStatus() {
  return { provider: PROVIDER, model: PROVIDER === 'none' ? 'rule-based' : MODEL, live: PROVIDER !== 'none' };
}

// ---------- prompts ----------

const SYSTEM_EXPLAIN = `You are the Financial Explainer agent of LiquidityLens, an exit-risk analyzer.
You receive a JSON risk report computed by a deterministic engine. Your job is to explain it to a non-expert investor.

Hard rules:
- Use ONLY numbers that appear in the report. Never invent, estimate or recompute figures. Round only as the report does (you may round to 2 decimals or whole numbers).
- Do NOT predict price direction. Do NOT recommend buying, selling or holding. You may explain how exit cost changes with horizon or order size, as the report shows.
- Be concrete and plain-language. Explain jargon (spread, depth, market impact) in a few words the first time.
- Mention which scenario assumptions drive the differences.
- If report.pnl exists, the user told us their buy price: state the paper profit/loss (pnl.paper) and the real profit/loss after exit costs (pnl.byScenario.normal), and the break-even price. Warn clearly if pnl.profitTurnsToLoss is true.
- If report.horizonCurve exists, mention which horizon is cheapest (horizonCurveCheapest) and that waiting longer adds price risk.
- If the data source is demo or cached, say so. If asset.depthModel.type is "sqrt-impact", say the order book is modeled from real volume and volatility, not observed.

Return ONLY a JSON object (no markdown fences) with exactly these keys:
{
  "headline": "one sentence answering 'Can I actually exit?' for this position",
  "summary": "2-3 sentence plain-language summary",
  "whyThisRating": ["3-5 short bullets explaining the risk class, each citing a metric"],
  "keyIndicators": [{"name": "indicator", "value": "value as in report with unit", "meaning": "what it means for this exit"}],
  "scenarioComparison": "2-3 sentences comparing normal, volatile and stressed outcomes",
  "whatChangesTheOutcome": ["2-4 bullets on factors that would change exit cost, e.g. a longer horizon or smaller size, grounded in the report"],
  "caveats": ["1-3 short bullets about limitations of this estimate"]
}`;

const SYSTEM_ASK = `You are the Financial Explainer agent of LiquidityLens. Answer the user's question using ONLY the JSON risk report provided.
Rules: use only numbers present in the report; if the report does not contain the answer, say so and say what data would be needed.
Never predict prices or recommend buying/selling/holding. Keep answers under 150 words, plain language, no markdown headings.`;

/** Report without bulky arrays — what the model sees. */
function compactReport(report) {
  const { bookExcerpt, explanation, registration, ...rest } = report;
  return rest;
}

// ---------- providers ----------

// Busy (429) or server errors (5xx) are retried, then other models are tried, so a demo never
// depends on one model being free at that moment. Override the backups with AI_FALLBACK_MODELS.
const FALLBACKS = {
  gemini: ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'],
  openai: [],
  anthropic: [],
};
const RETRYABLE = (status) => status === 429 || status === 408 || status >= 500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function modelChain() {
  const extra = (process.env.AI_FALLBACK_MODELS || '').split(',').map((m) => m.trim()).filter(Boolean);
  return [...new Set([MODEL, ...extra, ...(FALLBACKS[PROVIDER] || [])])];
}

async function callOnce(model, system, user, { json, maxTokens }) {
  const timeout = AbortSignal.timeout(Number(process.env.AI_TIMEOUT_MS || 30000));
  let res;
  if (PROVIDER === 'anthropic') {
    res = await fetch(process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: timeout,
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
    });
  } else if (PROVIDER === 'openai') {
    const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      signal: timeout,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      }),
    });
  } else if (PROVIDER === 'gemini') {
    const base = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent`;
    res = await fetch(url, {
      method: 'POST',
      signal: timeout,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: Math.max(maxTokens * 3, 4000), ...(json ? { responseMimeType: 'application/json' } : {}) },
      }),
    });
  } else {
    throw new Error('No AI provider configured');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`${PROVIDER} ${res.status} (${model}): ${body?.error?.message || JSON.stringify(body).slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  if (PROVIDER === 'anthropic') return body.content.filter((c) => c.type === 'text').map((c) => c.text).join('');
  if (PROVIDER === 'openai') return body.choices[0].message.content;
  const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
  if (!text) throw Object.assign(new Error(`gemini returned no text (${model})`), { status: 502 });
  return text;
}

let lastModelUsed = null;
async function callModel(system, user, { json = false, maxTokens = 1200 } = {}) {
  if (PROVIDER === 'gemini') {
    // Shared Gemini client: several keys, quota-aware model fallback.
    const { response, model } = await generate({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { maxOutputTokens: Math.max(maxTokens * 3, 4000), ...(json ? { responseMimeType: 'application/json' } : {}) },
    }, { lite: !json });
    const text = textOf(response);
    if (!text) throw Object.assign(new Error(`gemini returned no text (${model})`), { status: 502 });
    lastModelUsed = model;
    return text;
  }
  let lastErr;
  for (const model of modelChain()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const text = await callOnce(model, system, user, { json, maxTokens });
        lastModelUsed = model;
        return text;
      } catch (err) {
        lastErr = err;
        // 404/400 for a model name: skip straight to the next model. Busy/5xx: retry once, then move on.
        if (err.status === 404 || err.status === 400) break;
        if (!RETRYABLE(err.status ?? 500)) throw err;
        if (attempt === 0) await sleep(900);
      }
    }
  }
  throw lastErr;
}

function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model did not return JSON');
  return JSON.parse(text.slice(start, end + 1));
}

const REQUIRED_KEYS = ['headline', 'summary', 'whyThisRating', 'keyIndicators', 'scenarioComparison', 'whatChangesTheOutcome', 'caveats'];

function normalizeExplanation(obj) {
  const arr = (x) => (Array.isArray(x) ? x.map(String) : x ? [String(x)] : []);
  return {
    headline: String(obj.headline || ''),
    summary: String(obj.summary || ''),
    whyThisRating: arr(obj.whyThisRating),
    keyIndicators: (Array.isArray(obj.keyIndicators) ? obj.keyIndicators : []).map((k) => ({
      name: String(k?.name ?? ''),
      value: String(k?.value ?? ''),
      meaning: String(k?.meaning ?? ''),
    })),
    scenarioComparison: String(obj.scenarioComparison || ''),
    whatChangesTheOutcome: arr(obj.whatChangesTheOutcome),
    caveats: arr(obj.caveats),
  };
}

// ---------- grounding check ----------

function collectNumbers(obj, out = []) {
  if (typeof obj === 'number' && Number.isFinite(obj)) out.push(obj);
  else if (Array.isArray(obj)) obj.forEach((v) => collectNumbers(v, out));
  else if (obj && typeof obj === 'object') Object.values(obj).forEach((v) => collectNumbers(v, out));
  return out;
}

/**
 * Finds every number in the AI text and checks it against numbers in the report
 * (allowing rounding, thousands separators, and k/M suffixes). Small integers (≤ 10) and common
 * constants (e.g. 24, 7, 15, 100, the scenario multipliers) are treated as structural, not data.
 */
export function groundingCheck(explanationText, report) {
  // Urdu/Arabic digits and separators → Western, so Urdu answers are checked the same way.
  explanationText = String(explanationText)
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\u066B/g, '.')
    .replace(/\u066C/g, ',');
  const reportNums = collectNumbers(compactReport(report));
  const derived = new Set();
  for (const n of reportNums) {
    derived.add(n);
    derived.add(Math.abs(n));
    derived.add(n * 100); // fraction → percent
    derived.add(100 - n); // e.g. 40% reduction ↔ multiplier 0.6
    derived.add((1 - n) * 100);
    derived.add((n - 1) * 100);
  }
  const candidates = [...derived];
  const structural = new Set([12, 15, 24, 25, 30, 48, 50, 60, 72, 75, 90, 100, 168, 365]);

  const found = [];
  const re = /(?<![A-Za-z])[-−]?\$?\d[\d,]*(?:\.\d+)?\s?(?:%|k|K|M|m|bps|×|x)?/g;
  for (const m of explanationText.matchAll(re)) {
    const raw = m[0].trim();
    let s = raw.replace(/[$,\s−]/g, (c) => (c === '−' ? '-' : ''));
    let mult = 1;
    if (/[kK]$/.test(s)) mult = 1e3;
    if (/[M]$/.test(s) || /m$/.test(s)) mult = 1e6;
    s = s.replace(/(%|k|K|M|m|bps|×|x)$/, '');
    const value = Number(s) * mult;
    if (!Number.isFinite(value)) continue;
    if (Number.isInteger(value) && Math.abs(value) <= 10) continue;
    if (structural.has(Math.abs(value))) continue;
    if (/^(19|20)\d\d$/.test(s)) continue; // years
    found.push({ raw, value });
  }

  const tolerance = (v, c) => {
    const decimals = (String(v).split('.')[1] || '').length;
    const absTol = Math.max(0.5 * 10 ** -decimals, Math.abs(c) * 0.006);
    return Math.abs(Math.abs(v) - Math.abs(c)) <= absTol;
  };
  const results = found.map((f) => ({ ...f, grounded: candidates.some((c) => tolerance(f.value, c)) }));
  const ungrounded = results.filter((x) => !x.grounded).map((x) => x.raw);
  return {
    numbersChecked: results.length,
    numbersGrounded: results.length - ungrounded.length,
    ungrounded: [...new Set(ungrounded)],
    passed: ungrounded.length === 0,
  };
}

function explanationToText(e) {
  return [
    e.headline,
    e.summary,
    ...e.whyThisRating,
    ...e.keyIndicators.map((k) => `${k.name} ${k.value} ${k.meaning}`),
    e.scenarioComparison,
    ...e.whatChangesTheOutcome,
    ...e.caveats,
  ].join('\n');
}

// ---------- rule-based fallback (same structure, always grounded) ----------

const money = (x, q = 'USD') => {
  const sym = ['USD', 'USDT', 'USDC', 'FDUSD', 'TUSD', 'BUSD', 'DAI'].includes(q) ? '$' : '';
  const s = Number(x).toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: Math.abs(x) < 1000 ? 2 : 0 });
  return sym ? `${sym}${s}` : `${s} ${q}`;
};
const pct = (x, d = 2) => `${Number(x).toFixed(d)}%`;

export function ruleBasedExplanation(report) {
  const { position, market, scenarios, score, flags, asset } = report;
  const q = asset.quote;
  const [n, v, s] = ['normal', 'volatile', 'stressed'].map((k) => scenarios.find((x) => x.key === k));
  const critical = flags.filter((f) => f.severity === 'critical');
  const canExit =
    score.class === 'LOW'
      ? 'Yes — this position can likely be exited close to its displayed value.'
      : score.class === 'MODERATE'
        ? 'Mostly — but expect a noticeable discount to the displayed value.'
        : score.class === 'HIGH'
          ? 'Only at a meaningful cost — the market is thin relative to this position.'
          : 'Not near the displayed price — exiting this position would likely be very costly.';
  const why = [
    `Liquidity score ${score.value.toFixed(1)}/100 (${score.class} exit risk).`,
    `Selling ${position.quantity.toLocaleString()} ${asset.base} is ${pct(report.positionMetrics.pctOfDailyVolume)} of ${market.volumeBasis || '24h volume'} and ${report.positionMetrics.positionToDepth2Pct.toFixed(2)}× the bids within 2% of mid.`,
    `Bid–ask spread is ${market.spreadBps.toFixed(2)} bps and daily volatility is ${pct(market.volatility.dailyPct)}.`,
  ];
  if (critical.length) why.push(`Critical flags: ${critical.map((f) => f.code.replace(/_/g, ' ').toLowerCase()).join(', ')}.`);
  const changes = [];
  if (position.horizon.hours === 0) changes.push('This estimate assumes one immediate market order; spreading the sale over a longer horizon lets the order book refill between child orders.');
  else if (n.horizon?.fallbackToImmediate) changes.push(`The chosen horizon needs ${pct(n.horizon.participationPct)} of expected volume, which is not realistic, so the estimate falls back to an immediate sale. A longer horizon would change this.`);
  else changes.push(`Over this horizon the sale needs ${pct(n.horizon.participationPct)} of expected volume (${n.horizon.feasibility.toLowerCase()}).`);
  changes.push('A smaller position uses less of the visible bid depth and lowers market impact.');
  if (position.feeBps === 0) changes.push('Exchange fees are excluded; adding them would lower proceeds slightly.');
  return {
    headline: canExit,
    summary:
      `Your ${position.quantity.toLocaleString()} ${asset.base} shows a displayed value of ${money(position.displayedValue, q)}. In normal conditions the modeled proceeds are ${money(n.headline.netProceeds, q)}, a cost of ${money(n.headline.costAbs, q)} (${pct(n.headline.costPct)}) caused by walking down the order book (market impact).` +
      (report.pnl
        ? ` You paid ${money(report.pnl.costBasis, q)}: on screen that is ${report.pnl.paper.pnlAbs >= 0 ? 'a profit' : 'a loss'} of ${money(Math.abs(report.pnl.paper.pnlAbs), q)}, but after selling it is ${report.pnl.byScenario.normal.pnlAbs >= 0 ? 'a profit' : 'a loss'} of ${money(Math.abs(report.pnl.byScenario.normal.pnlAbs), q)}.`
        : ''),
    whyThisRating: why,
    keyIndicators: [
      { name: 'Bid–ask spread', value: `${market.spreadBps.toFixed(2)} bps`, meaning: 'The gap between best buy and sell prices; every sale starts this far below mid.' },
      { name: 'Bid depth within 2%', value: money(market.depth.within2Pct, q), meaning: 'How much buyers will absorb before the price falls more than 2%.' },
      { name: `Position vs ${market.volumeBasis || '24h volume'}`, value: pct(report.positionMetrics.pctOfDailyVolume), meaning: 'Share of a full day of trading this sale represents.' },
      { name: 'Daily volatility', value: pct(market.volatility.dailyPct), meaning: 'Typical daily price swing; higher means more uncertainty during the exit.' },
    ],
    scenarioComparison: `Normal: ${money(n.headline.netProceeds, q)} (−${pct(n.headline.costPct)}). High volatility (spread ×2.5, 40% less bid size): ${money(v.headline.netProceeds, q)} (−${pct(v.headline.costPct)}). Stressed (spread ×4, 70% less bid size, volume −60%): ${money(s.headline.netProceeds, q)} (−${pct(s.headline.costPct)}).`,
    whatChangesTheOutcome: changes,
    caveats: [
      asset.depthModel?.type === 'sqrt-impact'
        ? 'The stock order book is modeled from real volume and volatility (no free Level 2 data), so depth is an estimate.'
        : `Based on a single order-book snapshot from ${asset.sourceLabel}.`,
      'Scenario multipliers are stated assumptions, not forecasts.',
      'This is not investment advice or a price prediction.',
    ],
  };
}

// ---------- public API ----------

const URDU_RULE = `\nLANGUAGE: Write every text value in Urdu (Urdu script, simple everyday words, not Roman Urdu). Keep JSON keys in English. Write all numbers with Western digits (0-9) exactly as in the report, keep $ and % signs, and keep tickers (BTC, TSLA) in English letters.`;

export async function explain(report, { lang = 'en' } = {}) {
  lang = lang === 'ur' ? 'ur' : 'en';
  const status = aiStatus();
  let explanation;
  let provider = status.provider;
  let model = status.model;
  let fallbackReason = null;

  if (status.live) {
    try {
      const text = await callModel(SYSTEM_EXPLAIN + (lang === 'ur' ? URDU_RULE : ''), `Risk report JSON:\n${JSON.stringify(compactReport(report))}`, { json: true, maxTokens: 1500 });
      const parsed = extractJson(text);
      const missing = REQUIRED_KEYS.filter((k) => !(k in parsed));
      if (missing.length) throw new Error(`Model response missing keys: ${missing.join(', ')}`);
      explanation = normalizeExplanation(parsed);
    } catch (err) {
      fallbackReason = err.message;
    }
  }
  if (explanation && lastModelUsed) model = lastModelUsed;
  if (!explanation) {
    explanation = ruleBasedExplanation(report);
    provider = 'rule-based';
    model = 'liquiditylens-template-v1';
    if (lang === 'ur') fallbackReason = fallbackReason || 'Urdu needs the AI explainer; showing the English rule-based explanation.';
  }
  const grounding = groundingCheck(explanationToText(explanation), report);
  return {
    agent: 'Agent 3 — Financial Explainer',
    provider,
    model,
    generatedAt: new Date().toISOString(),
    lang: provider === 'rule-based' ? 'en' : lang,
    ...(fallbackReason ? { fallbackReason: fallbackReason.slice(0, 300) } : {}),
    grounding,
    content: explanation,
  };
}

export async function ask(report, question, history = [], lang = 'en') {
  const q = String(question || '').slice(0, 1000).trim();
  if (!q) {
    const e = new Error('Question is empty.');
    e.status = 400;
    throw e;
  }
  const status = aiStatus();
  if (!status.live) {
    return {
      provider: 'rule-based',
      answer:
        'Live Q&A needs an AI key (set ANTHROPIC_API_KEY, OPENAI_API_KEY or GEMINI_API_KEY in server/.env). Every figure behind this report is shown in the panels above.',
      grounding: null,
    };
  }
  const convo = history
    .slice(-6)
    .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${String(h.content).slice(0, 800)}`)
    .join('\n');
  const user = `Risk report JSON:\n${JSON.stringify(compactReport(report))}\n\n${convo ? `Conversation so far:\n${convo}\n\n` : ''}Question: ${q}`;
  const answer = (await callModel(SYSTEM_ASK + (lang === 'ur' ? '\nAnswer in Urdu (Urdu script). Keep numbers in Western digits exactly as in the report.' : '\nIf the question is in Urdu or Roman Urdu, answer in the same language.'), user, { maxTokens: 500 })).trim();
  return { provider: status.provider, model: lastModelUsed || status.model, answer, grounding: groundingCheck(answer, report) };
}
