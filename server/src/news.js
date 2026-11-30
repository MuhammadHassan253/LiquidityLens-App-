// "Why is it moving today?": Gemini with Google Search grounding reads today's news for the asset
// and returns 3 short reasons plus the overall mood, with links to the sources it used.
// Results are cached for 15 minutes per asset and language to save quota.

import { SUPPORTED_ASSETS } from './marketData.js';
import { resolveSymbol } from './assistant.js';
import { generate, textOf, geminiLive, langRule, normLang, GeminiUnavailable } from './gemini.js';

const bySymbol = Object.fromEntries(SUPPORTED_ASSETS.map((a) => [a.symbol, a]));
const cache = new Map();
const TTL = 15 * 60 * 1000;

function searchName(a) {
  if (a.assetClass === 'crypto') return `${a.name.replace(/\s*\(.*\)/, '')} (${a.symbol.replace(/USDT$/, '')}) crypto price`;
  if (a.assetClass === 'stock') return `${a.name} (${a.symbol}) stock price`;
  if (a.assetClass === 'commodity') return `${a.name} price`;
  return a.name;
}

const MOODS = ['positive', 'negative', 'mixed', 'calm'];

export function parseNewsText(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  let mood = 'mixed';
  const points = [];
  for (const l of lines) {
    const m = l.match(/^\**\s*mood\s*\**\s*[:：]\s*\**\s*([a-z]+)/i);
    if (m && MOODS.includes(m[1].toLowerCase())) { mood = m[1].toLowerCase(); continue; }
    const b = l.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (b) points.push(b[1].replace(/\*\*/g, '').replace(/\s*\[\d+(?:,\s*\d+)*\]/g, '').trim());
  }
  if (!points.length) {
    // Model ignored the bullet format: use its sentences.
    points.push(...text.replace(/^.*mood.*$/gim, '').split(/(?<=[.!?۔])\s+/).map((s) => s.trim()).filter((s) => s.length > 20).slice(0, 3));
  }
  return { mood, points: points.slice(0, 3) };
}

// ---------- backup: Google News headlines + Gemini (no search tool) ----------
// Google Search grounding has its own, small free quota. When it is used up we read today's
// headlines from the public Google News RSS feed and let Gemini explain them with the normal quota.

const decode = (x) => x.replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

export function parseRss(xml, max = 8) {
  const items = [];
  for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const tag = (t) => { const x = m[1].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)<\\/${t}>`)); return x ? decode(x[1]) : ''; };
    const source = tag('source');
    let title = tag('title');
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    const url = tag('link');
    const at = Date.parse(tag('pubDate'));
    if (title && /^https?:\/\//.test(url)) items.push({ title, url, source: source || new URL(url).hostname, at: Number.isFinite(at) ? at : null });
  }
  return items.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, max);
}

async function headlines(asset) {
  const q = encodeURIComponent(`${searchName(asset)} when:2d`);
  const base = (process.env.NEWS_RSS_URL || 'https://news.google.com/rss/search').replace(/\/$/, '');
  const res = await fetch(`${base}?q=${q}&hl=en-US&gl=US&ceid=US:en`, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'LiquidityLens/1.0' } });
  if (!res.ok) throw Object.assign(new Error(`News feed returned ${res.status}`), { status: 502 });
  return parseRss(await res.text());
}

async function newsFromHeadlines(asset, lang) {
  const items = await headlines(asset);
  if (!items.length) throw Object.assign(new Error('No recent news found for this asset.'), { status: 404 });
  const list = items.map((h, i) => `[${i + 1}] ${h.title} (${h.source}${h.at ? `, ${new Date(h.at).toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''})`).join('\n');
  let text = '';
  let model = null;
  try {
    const r = await generate({
      contents: [{ role: 'user', parts: [{ text: `These are today's news headlines about the ${searchName(asset)}:\n${list}\n\nUsing ONLY these headlines, explain in exactly 3 short bullet points WHY its price is moving. One sentence each, max 25 words, no advice, no predictions. After each bullet add the headline numbers it uses, like [2].\n${langRule(lang)}\nFormat exactly:\nMOOD: <positive|negative|mixed|calm>\n- <reason> [n]\n- <reason> [n]\n- <reason> [n]\n(Write MOOD and the mood value in English.)` }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 2000 },
    }, { lite: true, timeoutMs: 25000 });
    text = textOf(r.response);
    model = r.model;
  } catch (err) {
    if (err.status !== 429) throw err;
  }
  const used = new Set([...text.matchAll(/\[(\d+)(?:,\s*(\d+))*\]/g)].flatMap((m) => m[0].match(/\d+/g).map(Number)));
  const parsed = text ? parseNewsText(text) : { mood: 'mixed', points: items.slice(0, 3).map((h) => h.title) };
  const picked = items.filter((_, i) => used.has(i + 1));
  const sources = (picked.length ? picked : items.slice(0, 3)).slice(0, 5).map((h) => ({ title: h.source.slice(0, 80), url: h.url }));
  return {
    mood: parsed.mood,
    points: parsed.points,
    sources,
    via: text ? 'gemini+google-news' : 'google-news',
    model,
  };
}

export async function marketNews(symbolRaw, lang = 'en') {
  lang = normLang(lang);
  const symbol = resolveSymbol(symbolRaw);
  if (!symbol) throw Object.assign(new Error('Unknown asset.'), { status: 404 });
  const asset = bySymbol[symbol];
  if (asset.assetClass === 'demo') return { symbol, demo: true, mood: 'calm', points: [], sources: [] };
  if (!geminiLive()) throw new GeminiUnavailable('Live news needs Gemini. Add GEMINI_API_KEY to the server environment.');

  const key = `${symbol}:${lang}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return { ...hit.data, cached: true };

  const today = new Date().toISOString().slice(0, 10);
  const prompt = `Today is ${today}. Search the web for the latest news (last 2 days) about the ${searchName(asset)}.
Explain in exactly 3 short bullet points WHY its price is moving right now. Each bullet: one sentence, max 25 words, a concrete reason (event, data, news), no advice, no price predictions.
${langRule(lang)}
Format exactly:
MOOD: <positive|negative|mixed|calm>
- <reason 1>
- <reason 2>
- <reason 3>
(Write the word MOOD and the mood value in English.)`;

  let response;
  let model;
  try {
    ({ response, model } = await generate({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 3000 },
    }, { timeoutMs: 40000, lite: true }));
  } catch (err) {
    // Search grounding quota used up, or search unavailable: fall back to Google News headlines.
    console.warn(`[news] Google Search grounding failed (${err.message.slice(0, 120)}); using Google News headlines.`);
    const alt = await newsFromHeadlines(asset, lang);
    const data = { symbol, name: asset.name, lang, ...alt, searchQueries: [], searchEntryPoint: null, grounded: true, fetchedAt: new Date().toISOString() };
    if (alt.points.length) cache.set(key, { at: Date.now(), data });
    return data;
  }

  const text = textOf(response);
  const { mood, points } = parseNewsText(text);
  const gm = response.candidates?.[0]?.groundingMetadata || {};
  const seen = new Set();
  const sources = (gm.groundingChunks || [])
    .map((c) => c.web)
    .filter((w) => w?.uri && !seen.has(w.title || w.uri) && seen.add(w.title || w.uri))
    .slice(0, 5)
    .map((w) => ({ title: String(w.title || 'Source').slice(0, 80), url: w.uri }));

  const data = {
    symbol,
    name: asset.name,
    lang,
    mood,
    points,
    sources,
    searchQueries: (gm.webSearchQueries || []).slice(0, 3),
    // Google requires showing its Search Suggestions chip when grounding is used.
    searchEntryPoint: gm.searchEntryPoint?.renderedContent || null,
    grounded: sources.length > 0,
    via: 'gemini+google-search',
    model,
    fetchedAt: new Date().toISOString(),
  };
  if (points.length) cache.set(key, { at: Date.now(), data });
  return data;
}
