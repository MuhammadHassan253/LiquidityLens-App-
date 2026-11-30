// Gemini features with a mocked Gemini API: function calling, vision, search grounding, Urdu.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'gemini';
process.env.GEMINI_API_KEY = 'test-key';
process.env.AI_MODEL = 'gemini-flash-latest';

const seen = [];
const realFetch = globalThis.fetch;
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (!u.includes('generativelanguage')) return realFetch(url, opts);
  const body = JSON.parse(opts.body);
  seen.push({ url: u, body, key: opts.headers['x-goog-api-key'] });
  const parts = body.contents.at(-1).parts;
  const userText = parts.map((p) => p.text || '').join(' ');
  const sys = body.systemInstruction?.parts?.[0]?.text || '';

  if (body.tools?.[0]?.functionDeclarations) {
    if (/hello/i.test(userText)) return json({ candidates: [{ content: { parts: [{ text: 'Which asset and how much do you hold?' }] } }] });
    if (/gold or silver/i.test(userText)) {
      return json({ candidates: [{ content: { parts: [{ functionCall: { name: 'compare_assets', args: { symbols: ['GOLD', 'SILVER'], value_usd: 5000 } } }] } }] });
    }
    return json({ candidates: [{ content: { parts: [{ functionCall: { name: 'analyze_position', args: { symbol: 'BTCUSDT', quantity: 2, buy_price: 60000, horizon: '7d' } } }] } }] });
  }
  if (body.tools?.[0]?.google_search) {
    return json({
      candidates: [{
        content: { parts: [{ text: 'MOOD: positive\n- ETF inflows rose this week [1].\n- **Fed** signalled a rate cut.\n- Miners held their coins.' }] },
        groundingMetadata: {
          webSearchQueries: ['bitcoin price news'],
          groundingChunks: [{ web: { uri: 'https://example.com/a', title: 'reuters.com' } }, { web: { uri: 'https://example.com/b', title: 'reuters.com' } }, { web: { uri: 'https://example.com/c', title: 'coindesk.com' } }],
          searchEntryPoint: { renderedContent: '<div>chips</div>' },
        },
      }],
    });
  }
  if (parts.some((p) => p.inlineData)) {
    assert.equal(body.generationConfig.responseSchema.type, 'OBJECT');
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ source_app: 'Binance', holdings: [
      { name: 'ABC Token', ticker: 'ABC', quantity: 1000, buy_price: 9.5 },
      { name: 'Pepe', ticker: 'PEPE', quantity: 5000000 },
    ] }) }] } }] });
  }
  if (sys.includes('portfolio exit analysis')) {
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ headline: 'Shown $10,000, you get $9,165.', points: ['Hidden cost $835.', 'Stressed is worse.', 'ABC is hardest.'] }) }] } }] });
  }
  if (sys.includes('Return ONLY a JSON object')) {
    const urdu = sys.includes('LANGUAGE: Write every text value in Urdu');
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      headline: urdu ? 'ابھی بیچنے پر ۸٫۳۵% لاگت آئے گی۔' : 'Selling now costs 8.35%.',
      summary: urdu ? 'آپ کو $9,165 ملیں گے۔' : 's', whyThisRating: ['a'], keyIndicators: [], scenarioComparison: 'c', whatChangesTheOutcome: ['w'], caveats: ['x'],
    }) }] } }] });
  }
  return json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
};

const app = (await import('../src/index.js')).default;
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const post = (p, b) => realFetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json() }));
test.after(() => server.close());

test('assistant: Gemini function call becomes an analyze request', async () => {
  const r = await post('/api/assistant', { message: 'I have 2 bitcoin bought at 60k, need to sell this week' });
  assert.equal(r.status, 200);
  assert.equal(r.body.action, 'analyze');
  assert.equal(r.body.via, 'gemini');
  assert.deepEqual(r.body.input, { symbol: 'BTCUSDT', assetClass: 'crypto', quantity: 2, buyPrice: 60000, horizon: '7d', feeBps: 0 });
  assert.equal(seen.at(-1).key, 'test-key');
  assert.ok(!seen.at(-1).url.includes('key='), 'API key is sent in a header, not the URL');
});

test('assistant: compare call and clarifying question', async () => {
  const c = await post('/api/assistant', { message: '$5000 of gold or silver, which is easier?' });
  assert.equal(c.body.action, 'compare');
  assert.equal(c.body.input.valueUsd, 5000);
  assert.deepEqual(c.body.input.assets.map((a) => a.symbol), ['GOLD', 'SILVER']);
  const q = await post('/api/assistant', { message: 'hello' });
  assert.equal(q.body.action, 'reply');
  assert.match(q.body.reply, /Which asset/);
});

test('vision: screenshot → holdings, unsupported ones flagged', async () => {
  const r = await post('/api/portfolio/scan', { image: 'A'.repeat(500), mimeType: 'image/png' });
  assert.equal(r.status, 200);
  assert.equal(r.body.sourceApp, 'Binance');
  assert.equal(r.body.holdings.length, 2);
  assert.equal(r.body.holdings[0].symbol, 'ABC-DEMO');
  assert.equal(r.body.holdings[1].supported, false);
});

test('portfolio analyze: totals, P&L and grounded Gemini summary', async () => {
  const r = await post('/api/portfolio/analyze', { holdings: [{ symbol: 'ABC-DEMO', quantity: 1000, buyPrice: 9.5 }, { symbol: 'PEPE', quantity: 5 }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.totals.displayedValue, 10000);
  assert.equal(r.body.totals.realValue, 9165);
  assert.equal(r.body.totals.hiddenCost, 835);
  assert.equal(r.body.totals.costBasis, 9500);
  assert.equal(r.body.rows.at(-1).error.includes('not supported'), true);
  assert.equal(r.body.summary.via, 'gemini');
  assert.equal(r.body.summary.grounding.passed, true);
});

test('news: Google Search grounding → mood, 3 reasons, deduplicated sources', async () => {
  const r = await realFetch(`${base}/api/news/BTCUSDT?lang=en`).then((x) => x.json());
  assert.equal(r.mood, 'positive');
  assert.deepEqual(r.points, ['ETF inflows rose this week.', 'Fed signalled a rate cut.', 'Miners held their coins.']);
  assert.deepEqual(r.sources.map((s) => s.title), ['reuters.com', 'coindesk.com']);
  assert.equal(r.searchEntryPoint, '<div>chips</div>');
  const again = await realFetch(`${base}/api/news/BTCUSDT?lang=en`).then((x) => x.json());
  assert.equal(again.cached, true);
  const demo = await realFetch(`${base}/api/news/ABC-DEMO`).then((x) => x.json());
  assert.equal(demo.demo, true);
});

test('Urdu explanation: Urdu prompt, Urdu digits pass the grounding check', async () => {
  const a = await post('/api/analyze', { symbol: 'ABC-DEMO', quantity: 1000, horizon: 'now' });
  const e = await post(`/api/reports/${a.body.report.id}/explain`, { report: a.body.report, lang: 'ur' });
  assert.equal(e.status, 200);
  const ex = e.body.report.explanation;
  assert.equal(ex.lang, 'ur');
  assert.match(ex.content.headline, /بیچنے/);
  assert.equal(ex.grounding.passed, true, JSON.stringify(ex.grounding));
});

test('quota: 429 on the first key moves to the second key, no retry on the same key', async () => {
  const { generate } = await import('../src/gemini.js');
  const saved = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'used-up, fresh';
  const before = globalThis.fetch;
  const tried = [];
  globalThis.fetch = async (url, opts) => {
    tried.push(opts.headers['x-goog-api-key']);
    if (opts.headers['x-goog-api-key'] === 'used-up') return json({ error: { message: 'You exceeded your current quota' } }, 429);
    return json({ candidates: [{ content: { parts: [{ text: 'hi' }] } }] });
  };
  const r = await generate({ contents: [{ role: 'user', parts: [{ text: 'x' }] }] });
  assert.deepEqual(tried, ['used-up', 'fresh']);
  assert.equal(r.model, 'gemini-flash-latest');
  // every key used up → a friendly 429
  globalThis.fetch = async () => json({ error: { message: 'quota' } }, 429);
  await assert.rejects(generate({ contents: [] }), (e) => e.status === 429 && /free limit/.test(e.message));
  globalThis.fetch = before;
  process.env.GEMINI_API_KEY = saved;
});

test('timeout: a slow model is reported cleanly and the next model is tried', async () => {
  const { generate } = await import('../src/gemini.js');
  const before = globalThis.fetch;
  const models = [];
  globalThis.fetch = async (url) => {
    const m = decodeURIComponent(String(url).split('/models/')[1].split(':')[0]);
    models.push(m);
    if (models.length === 1) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    return json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
  };
  const r = await generate({ contents: [] }, { lite: true });
  assert.equal(models.length, 2);
  assert.notEqual(r.model, models[0]);
  globalThis.fetch = async () => { throw new DOMException('timeout', 'TimeoutError'); };
  await assert.rejects(generate({ contents: [] }, { timeoutMs: 5 }), (e) => e.status === 504 && /timed out/.test(e.message));
  globalThis.fetch = before;
});

test('news backup: search quota used up → Google News headlines explained by Gemini', async () => {
  const { marketNews } = await import('../src/news.js');
  const before = globalThis.fetch;
  const rss = `<rss><channel>
    <item><title>Bitcoin slips as ETF outflows grow - Reuters</title><link>https://news.google.com/rss/articles/a</link><pubDate>${new Date().toUTCString()}</pubDate><source url="https://reuters.com">Reuters</source></item>
    <item><title>Fed holds rates, crypto waits - CoinDesk</title><link>https://news.google.com/rss/articles/b</link><pubDate>${new Date().toUTCString()}</pubDate><source url="https://coindesk.com">CoinDesk</source></item>
  </channel></rss>`;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('news.google.com')) return new Response(rss, { status: 200 });
    const body = JSON.parse(opts.body);
    if (body.tools?.[0]?.google_search) return json({ error: { message: 'quota' } }, 429);
    return json({ candidates: [{ content: { parts: [{ text: 'MOOD: negative\n- ETF outflows grew this week [1].\n- The Fed held rates [2].\n- Traders are cautious [1, 2].' }] } }] });
  };
  const r = await marketNews('ETHUSDT', 'en');
  assert.equal(r.via, 'gemini+google-news');
  assert.equal(r.mood, 'negative');
  assert.deepEqual(r.points, ['ETF outflows grew this week.', 'The Fed held rates.', 'Traders are cautious.']);
  assert.deepEqual(r.sources.map((s) => s.title), ['Reuters', 'CoinDesk']);
  globalThis.fetch = before;
});

test('vision: when the first pass skips buy prices, a focused second pass fills them', async () => {
  const { scanPortfolio } = await import('../src/portfolio.js');
  const before = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url, opts) => {
    calls++;
    const body = JSON.parse(opts.body);
    const ask = body.contents[0].parts.map((p) => p.text || '').join(' ');
    if (/Look only for the BUY PRICE/.test(ask)) return json({ candidates: [{ content: { parts: [{ text: '{"prices":{"BTC":85500,"ETH":null}}' }] } }] });
    return json({ candidates: [{ content: { parts: [{ text: '{"holdings":[{"ticker":"BTC","quantity":5},{"ticker":"ETH","quantity":40}]}' }] } }] });
  };
  const r = await scanPortfolio('B'.repeat(500), 'image/jpeg');
  assert.equal(calls, 2);
  assert.equal(r.holdings[0].buyPrice, 85500);
  assert.equal(r.holdings[1].buyPrice, undefined);
  globalThis.fetch = before;
});
