# LiquidityLens: *"Can I actually exit?"*

AI-assisted liquidity and exit-risk analysis with verifiable blockchain reports on Avalanche.

> If I need to sell this asset, how hard could it be, and what might it cost me?

LiquidityLens walks your sale through the real order book, re-runs it in volatile and stressed markets, and explains the result in plain language. It can also register a fingerprint of the report on Avalanche so anyone can check later that the report was not changed.

---

## What's in the box

```
liquiditylens/
├── contracts/LiquidityLensRegistry.sol   ← open in REMIX, deploy to Avalanche Fuji
├── shared/                               ← canonical JSON (hashing) + contract ABI, used by server AND browser
├── server/                               ← VS CODE: Node/Express API
│   ├── src/marketData.js   Step 3: Binance live data + ABC demo asset + offline cache
│   ├── src/engine.js       Steps 4–5: Agent 1 (Liquidity Analyst) + Agent 2 (Stress Scenarios), deterministic
│   ├── src/explainer.js    Step 6: Agent 3 (Financial Explainer), AI plus a grounding check and rule-based fallback
│   ├── src/store.js        Off-chain report storage (full data never goes on-chain)
│   └── test/               19 automated tests
└── web/                                  ← VS CODE: React (Vite) dashboard + Core wallet
    └── src/components/     Form, result, market overview, Exit Ladder chart, scenarios, score, AI panel, verification
```

### How the workflow from the proposal maps to the code

| Proposal step | Where it happens |
|---|---|
| 1. Select an asset | `PositionForm.jsx`: US stocks & ETFs (TSLA, NVDA, AAPL, MSFT, AMZN, META, GOOGL, SPY or any US ticker), crypto (BTC, ETH, AVAX, SOL, BNB, XRP, DOGE, LINK, JOE or any Binance pair), ABC demo. Amount in units/shares **or USD** |
| 2. Quantity + exit horizon | Right now / 1h / 4h / 24h / 7d, plus an optional fee |
| 3. Load volume, spread, volatility, depth | Crypto, `marketData.js`: Binance 24h ticker, 5,000-level live order book, 168 hourly candles. Stocks, `stockData.js`: Alpaca live IEX quote + full-market daily bars (Yahoo Finance fallback); order book modeled (see Methodology) |
| 4. Liquidity metrics + exit estimates | `engine.js`: order-book walk (market impact), depth within 0.5/1/2/5%, % of volume, score 0–100 |
| 5. Normal / volatile / stressed | `engine.js` `SCENARIOS`: explicit multipliers, shown in the UI and stored in the report |
| 6. Plain-language AI explanation | `explainer.js`: structured explanation, grounded Q&A, and a check that each figure the AI writes exists in the report |
| 7. Register fingerprint on Avalanche | `chain.js` + contract: keccak256 of canonical report JSON → `registerReport()`; verify any time without a wallet |

**Commodities** (`stockData.js` → `FUTURES`): gold, silver, platinum, copper, WTI and Brent crude, natural gas, using front-month futures from Yahoo Finance (`GC=F`, `SI=F`, `PL=F`, `HG=F`, `CL=F`, `BZ=F`, `NG=F`), delayed about 10 minutes. Quantity is in the physical unit (oz, lb, barrels, MMBtu). Exchange volume in contracts is converted by contract size (gold 100 oz, silver 5,000 oz, platinum 50 oz, copper 25,000 lb, oil 1,000 bbl, gas 10,000 MMBtu); depth is modeled like stocks. Also available: **tokenized gold PAXG** (one token = one troy ounce, with a **live Binance order book**) and the ETFs **GLD, SLV, USO** (stock path).

**Your profit or loss** (optional "What did you pay?" field): a waterfall chart goes *paid → on screen → exit cost → you receive*, with paper P&L versus real P&L after selling, the break-even market price, and a warning when selling would turn a profit into a loss. It's stored in the report as `pnl` and covered by the on-chain fingerprint.

**Best time to sell** (`report.horizonCurve`): the same position priced for now / 1h / 4h / 24h / 7d, showing normal-day cost, rough-day cost and the ±1σ price swing. Unrealistic horizons are flagged "Too fast", and the cheapest feasible one is highlighted. Tap a bar to recalculate.

**Visual-first results:** scenario rows with cost bars, a score ring with six factor bars, a 7-day price sparkline, and the AI explanation cut to three takeaways (full text on demand). A 4-second animated splash plays once per visit; tap to skip.

**Compare mode** (`/api/compare`, `CompareForm.jsx`, `CompareResults.jsx`): sell the same USD amount of 2–8 stocks and coins, then rank them by exit cost and liquidity score. Open any row for the full report.

---

## Part 1 — Remix: deploy the contract (≈5 minutes)

1. **Core wallet:** install the Core browser extension (core.app) and create or import a wallet.
   - Switch to testnet: **Core → Settings → Advanced → Testnet Mode ON**. Core then uses **Avalanche Fuji C-Chain** (chain ID 43113). No manual network setup needed.
   - If MetaMask is also installed in the same browser, disable it while you work so Remix and the app talk to Core.
2. **Test AVAX:** copy your C-Chain address from Core (the `0x…` one) and use the official faucet on the Avalanche Builder Hub (`build.avax.network` → Faucet) or `faucet.quicknode.com/avalanche/fuji`. Around 0.1 AVAX is plenty; one registration costs ~140k gas.
3. Open **https://remix.ethereum.org** → in the File Explorer create `LiquidityLensRegistry.sol` → paste the contents of `contracts/LiquidityLensRegistry.sol` (or use "Upload file").
4. **Solidity Compiler** tab:
   - Compiler `0.8.20` or newer
   - Advanced configurations → **EVM version: `paris`** (the safest choice for any EVM chain; tested here) → Optimization on, 200 runs
   - Click **Compile**. A green tick should appear with no errors.
5. **Deploy & Run** tab → Environment **"Injected Provider – Core"** (it may show as just "Injected Provider") → Core pops up to connect → check the account and the "Custom (43113)" network shown under Environment → **Deploy** → approve in Core.
6. Copy the deployed **contract address** (under "Deployed Contracts").
7. Quick sanity check in Remix: call `totalReports` → `0`.

> Optional: verify the source on Snowtrace with Remix's "Contract Verification" plugin so judges can read it on the explorer.

## Part 2 — VS Code: run the app (≈5 minutes)

Needs **Node.js 18+** (20 or 22 recommended).

```bash
cd liquiditylens
npm install                         # installs server + web (npm workspaces)

cp server/.env.example server/.env  # Windows: copy server\.env.example server\.env
cp web/.env.example web/.env
```

Edit **`web/.env`** and paste the Remix address:
```
VITE_REGISTRY_ADDRESS=0xYourDeployedAddress
```

Optional: edit **`server/.env`** and add ONE AI key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY`). Without a key, the rule-based explainer runs, so the demo still works. Groq or other OpenAI-compatible APIs: set `OPENAI_API_KEY` + `OPENAI_BASE_URL` + `AI_MODEL`.

**Stocks:** create a free **Alpaca paper trading** account (alpaca.markets) → API Keys → Generate, then put both values in `server/.env`:
```
ALPACA_API_KEY_ID=your-key-id
ALPACA_API_SECRET_KEY=your-secret
```
Without these keys, stocks fall back to Yahoo Finance (commodity futures always use Yahoo; no key needed) (price, volume and volatility; spread estimated). Restart `npm run dev` after editing `.env`.

```bash
npm run dev     # API on http://localhost:8787, web on http://localhost:5173
npm test        # 19 tests: engine maths, hashing, grounding, full API flow
```

Open **http://localhost:5173**.

Production-style single server: `npm run build && npm start` → everything on http://localhost:8787.

---

## Part 3 — Go live on Vercel (free, no card)

The repo is Vercel-ready: `vercel.json` builds the website into `web/dist` (served from Vercel's CDN), and `api/index.js` runs the Express API as one serverless function in Frankfurt (`fra1`, so Binance doesn't block it). Every `/api/*` request is rewritten to that function.

1. vercel.com → **Sign up with GitHub** → **Add New → Project** → import **LiquidityLens**.
2. Framework preset **Other**. Leave Root Directory, Build and Output on the defaults, because `vercel.json` sets them.
3. **Environment Variables** (these are needed at build time):
   `VITE_REGISTRY_ADDRESS`, `VITE_CHAIN_ID=43113`, `VITE_RPC_URL=https://api.avax-test.network/ext/bc/C/rpc`, `VITE_EXPLORER_URL=https://testnet.snowtrace.io`. Optional: an AI key (`OPENAI_API_KEY` + `OPENAI_BASE_URL` + `AI_MODEL` for Groq, or `ANTHROPIC_API_KEY` / `GEMINI_API_KEY`) and Alpaca keys.
4. **Deploy**. Every later `git push` to `main` redeploys automatically, and the link stays the same.

Serverless notes: storage lives in `/tmp` and is not shared between instances. The browser therefore sends the report back with explain/ask/registration requests, and the server accepts it when the ID matches. On-chain records are permanent, so **Verify a saved file** always works. "Look up by ID" only finds reports on the same warm instance.

## Gemini features (MLH: Best Use of Gemini API)

LiquidityLens uses the Google Gemini API in five places. All of them need only `GEMINI_API_KEY`.

| Feature | Gemini capability | Where |
|---|---|---|
| **Talk to it**: "I have 2 BTC bought at 60k, sell this week" (English, Urdu, Roman Urdu, or voice) | Function calling (`analyze_position`, `compare_assets`) | `server/src/assistant.js`, `AssistantBar.jsx` |
| **Screenshot to portfolio**: upload or paste a screenshot of any broker/wallet app | Vision + structured JSON output (`responseSchema`) | `server/src/portfolio.js`, `PortfolioPanel.jsx` |
| **Why it's moving today**: 3 reasons + mood + source links | Google Search grounding (`google_search` tool) | `server/src/news.js`, `NewsCard.jsx` |
| **Plain-language explainer + Q&A** | JSON mode, grounding check on every number | `server/src/explainer.js`, `AIInsight.jsx` |
| **Urdu mode** (EN / اردو toggle) | Multilingual generation, Urdu digits normalised for the number check | all of the above |

Every number still comes from our deterministic engine: Gemini reads, explains and routes, and a grounding check rejects any figure that is not in the report. If Gemini is busy (503/429) the app retries, tries backup models (`gemini-flash-lite-latest`, …), and finally falls back to a rule-based explainer or parser, so a demo never breaks.

Optional: `GEMINI_MODEL` picks the model for these features (default `gemini-flash-latest`).

## Demo script (≈3 minutes)

1. **Hook:** "The screen says $10,000. What do you actually get?" Pick **ABC Token (demo data)**, 1,000, *Right now* → **Analyze**.
   → **$10,000 displayed. $9,165 if you sell it all now.** This is the exact example from our proposal: $835 / 8.35% lost to market impact.
2. **Exit ladder:** the ochre area is the money lost walking down the order book. Click **Low-liquidity / stressed**: the book runs out and a full exit near $10 is impossible.
3. **Horizon:** switch to *24 hours*. Cost drops to ~2.5% because the sale is split into 96 slices, but square-root market impact still applies. Show *1 hour*: it would need 200% of expected volume, so it is flagged **unrealistic** and falls back to the immediate cost.
4. **Real markets:** in **Commodities**, pick **Gold**, switch to **USD**, enter 2,000,000 → "This is an easy exit". Then choose **Tesla** under **Stocks**, then switch the amount to **USD** and enter 100,000,000. Compare "Right now" with "24 hours". Then choose **Avalanche (AVAX)**, which uses the real Binance order book.
5. **Compare:** click **Compare holdings** → $50,000 → Tesla, NVIDIA, Gold, Oil WTI, BTC, JOE → BTC and gold come out near zero cost and JOE is severe. Click **Open** on one row.
6. **AI:** read the headline. Point to the badge **"All N figures traced to the report"**: the AI cannot invent numbers without the app catching it. Ask: *"Why is the stressed exit so much worse?"*
7. **Blockchain:** **Register on Avalanche** → approve in Core → open the Snowtrace link. **Verify this report** → *Fingerprint matches*. **Verify a tampered copy** → proceeds +5% → *Fingerprint does not match*.
8. **Close:** "Instead of another AI trading bot, we help users understand the risk of getting out of a position."

**If Wi-Fi fails:** ABC demo works fully offline (except the Avalanche steps). Every live pair you analyzed earlier is cached and reused, labeled "cached". So **run each live pair you plan to demo once before you present.**

---

## Design

Trading-app style: white cards on cool gray, one brand blue (#0B5CFF), standard market colors (green = what you keep, orange = price impact, red = rough market), Inter typeface bundled locally so it works offline. The centrepiece is the **Sell preview** ticket: *You sell X → You receive about Y*, followed by price impact, the rough-market result and the liquidity score. Each asset page opens with a brokerage-style header: icon, name, price and the day's change.

## Methodology (for judges' questions)

**Displayed value** = quantity × last traded price.

**Immediate exit:** a market sell walks the bid side level by level. Proceeds = Σ(price × size filled). Any part the visible book can't absorb is valued 10% below the lowest visible bid, and flagged.

**Scenarios** transform the *observed* bid book (stated, not forecast):

| | Spread | Bid size | Bids' distance from mid | Volume | Volatility |
|---|---|---|---|---|---|
| Normal | ×1 | as observed | ×1 | ×1 | ×1 |
| High volatility | ×2.5 | −40% | ×1.25 | +30% | ×2 |
| Stressed | ×4 | −70% | ×1.5 | −60% | ×1.5 |

**Horizon exits:** one child order every 15 minutes, with the book assumed to refill between slices, **plus** square-root market impact `Y · σ_daily · √(Q / daily volume)`, Y = 1 (Almgren et al.; Tóth et al.). Participation = Q ÷ expected volume over the horizon: ≤10% feasible, 10–25% strained, >25% unrealistic (then the immediate estimate is used).

**Volatility:** standard deviation of hourly log returns over 7 days, ×√24 for daily. The **1σ price move** over the horizon is shown as uncertainty, not as cost.

**US stocks (modeled depth):** no free source publishes the US Level 2 order book. LiquidityLens uses the real best bid/ask (IEX via Alpaca), the real 20-session average daily volume (ADV) and 60-session daily volatility σ (full-market SIP bars), then builds a bid ladder from the square-root impact law. Its marginal discount is `1.5·σ·√(q / (ADV·5/390))`, so an immediate sale (worked within ~5 minutes) costs on average `σ·√(Q / (ADV·5/390))` plus half the spread. Horizon exits then apply the same slicing and square-root model as crypto. Example (TSLA-like, σ 3.5%, ADV 90M shares): $50k ≈ 0.05%, $100M now ≈ 1.8%, $100M over 24h ≈ 0.4%. If there's no usable live quote (e.g. overnight), the spread is estimated by liquidity tier and labeled. Every stock report says "Modeled depth".

**Liquidity score (0–100):** weighted log-scale sub-scores. Each measure gets 100 at its "good" threshold and 0 at its "bad" one:

| Measure | Weight | Good → Bad |
|---|---|---|
| Market impact (normal, chosen horizon) | 30% | 0.1% → 5% cost |
| Stress resilience (stressed cost) | 15% | 0.5% → 15% |
| Position ÷ bid depth within 2% | 15% | 0.05× → 1× |
| Position ÷ 24h volume | 15% | 0.1% → 10% |
| Bid–ask spread | 10% | 2 → 100 bps |
| Daily volatility | 15% | 2% → 12% |

Classes: ≥75 Low, 50–75 Moderate, 25–50 High, <25 Severe.

**Fingerprint:** `keccak256(UTF-8(canonical JSON))`. Keys are sorted recursively, there is no whitespace, and the `registration` block (the on-chain receipt, added after hashing) is excluded. The same code (`shared/canonical.js`) runs on the server and in the browser. On-chain storage holds only `reportId` (keccak of the readable ID), `hash`, `timestamp`, `submitter` and metadata like `AVAXUSDT|v1|HIGH|42`. Holdings stay off-chain. A registered report is immutable, and the server refuses to change its explanation afterwards.

**Honest limits:** single-venue, point-in-time snapshot; hidden/iceberg liquidity and other venues not included; scenario multipliers are assumptions; a matching hash proves integrity, not correctness. Not investment advice.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health`, `/api/config` | status, assets, horizons, scenario assumptions |
| GET | `/api/market/:symbol` | raw snapshot |
| POST | `/api/analyze` `{symbol, quantity, horizon, feeBps}` | report + fingerprint |
| POST | `/api/reports/:id/explain` | AI explanation (locked after registration) |
| POST | `/api/reports/:id/ask` `{question, history}` | grounded Q&A |
| GET | `/api/reports`, `/api/reports/:id` | stored reports |
| POST | `/api/reports/:id/registration` | record tx receipt (server checks the hash matches) |

## Troubleshooting

- **"Core wallet not found"**: install or unlock the Core extension and reload. Disable other wallet extensions if Core doesn't pop up.
- **Core is on mainnet**: turn on Testnet Mode (Settings → Advanced). The app also asks Core to switch to Fuji automatically.
- **"Registry not configured"**: set `VITE_REGISTRY_ADDRESS` in `web/.env`, then restart `npm run dev` (Vite reads .env at start).
- **Binance error 451 / unreachable**: the app already uses `data-api.binance.vision` first. Otherwise use ABC demo or a cached pair.
- **"Not enough AVAX for gas"**: use the Fuji faucet.
- **AI says "rule-based"**: no key in `server/.env`, or the AI call failed. The reason is shown in the panel.
- **Port busy**: change `PORT` in `server/.env` and the proxy target in `web/vite.config.js`.

---

*Don't just know what your asset is worth. Understand what it may cost to exit.*
