import { useEffect, useRef, useState } from 'react';
import { api } from './lib/api.js';
import { CHAIN } from './lib/chain.js';
import PositionForm from './components/PositionForm.jsx';
import ResultHero from './components/ResultHero.jsx';
import MarketStrip from './components/MarketStrip.jsx';
import ExitLadder from './components/ExitLadder.jsx';
import Scenarios from './components/Scenarios.jsx';
import ScorePanel from './components/ScorePanel.jsx';
import AIInsight from './components/AIInsight.jsx';
import ReportPanel from './components/ReportPanel.jsx';
import CompareForm from './components/CompareForm.jsx';
import CompareResults from './components/CompareResults.jsx';
import CandleBackdrop from './components/CandleBackdrop.jsx';
import Splash from './components/Splash.jsx';
import PnlCard from './components/PnlCard.jsx';
import ScenarioChart from './components/ScenarioChart.jsx';
import BestTimeChart from './components/BestTimeChart.jsx';
import AssistantBar from './components/AssistantBar.jsx';
import NewsCard from './components/NewsCard.jsx';
import PortfolioPanel from './components/PortfolioPanel.jsx';
import PortfolioResults from './components/PortfolioResults.jsx';
import AssetIcon from './components/AssetIcon.jsx';
import { t, tr, setUiLang } from './lib/i18n.js';

// ---------- pages ----------
const PAGES = [
  { key: '', label: 'Home', icon: 'home' },
  { key: 'ask', label: 'Ask Gemini', icon: 'spark' },
  { key: 'screenshot', label: 'Screenshot', icon: 'image' },
  { key: 'manual', label: 'Manual', icon: 'sliders' },
  { key: 'blockchain', label: 'Blockchain', icon: 'chain' },
];
const ROUTES = PAGES.map((p) => p.key);

function Icon({ name, size = 20 }) {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  switch (name) {
    case 'home': return <svg {...p}><path d="M3.5 11 12 4l8.5 7" /><path d="M6 9.5V20h12V9.5" /><path d="M10 20v-5h4v5" /></svg>;
    case 'spark': return <svg {...p}><path d="M12 2.5c.5 4.8 4.2 8.5 9 9-4.8.5-8.5 4.2-9 9-.5-4.8-4.2-8.5-9-9 4.8-.5 8.5-4.2 9-9Z" /></svg>;
    case 'image': return <svg {...p}><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2" /><path d="m4 18 5-5 4 4 3-3 4 4" /></svg>;
    case 'sliders': return <svg {...p}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>;
    case 'chain': return <svg {...p}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>;
    case 'arrow': return <svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
    default: return null;
  }
}

function useRoute() {
  const read = () => {
    const r = window.location.hash.replace(/^#\/?/, '').split('?')[0];
    return ROUTES.includes(r) ? r : '';
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = (r) => {
    if (window.location.hash.replace(/^#\/?/, '') !== r) window.location.hash = `/${r}`;
    setRoute(r);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return [route, go];
}

/** A mix for the home page: crypto first, then stocks, then commodities. */
function homeAssets(list = []) {
  const by = (c) => list.filter((a) => a.assetClass === c);
  return [...by('crypto').slice(0, 7), ...by('stock').slice(0, 6), ...by('commodity').slice(0, 6)];
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.getAttribute('data-theme') || 'dark');
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('ll-theme', theme); } catch { /* storage unavailable: still switches for this visit */ }
  }, [theme]);
  return [theme, () => setTheme((x) => (x === 'dark' ? 'light' : 'dark'))];
}

function useLang() {
  const [lang, setLang] = useState(() => {
    try { return localStorage.getItem('ll-lang') === 'ur' ? 'ur' : 'en'; } catch { return 'en'; }
  });
  useEffect(() => {
    try { localStorage.setItem('ll-lang', lang); } catch { /* storage unavailable */ }
    document.documentElement.lang = lang; // Urdu font + right-to-left paragraphs (styles.css)
  }, [lang]);
  return [lang, setLang];
}

function ThemeToggle({ theme, onToggle }) {
  const toLight = theme === 'dark';
  return (
    <button type="button" className="theme-toggle" onClick={onToggle} aria-label={`Switch to ${toLight ? 'light' : 'dark'} mode`}>
      {toLight ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" /></svg>
      )}
      <span className="theme-label">{tr(toLight ? 'Light' : 'Dark')}</span>
    </button>
  );
}

function LangToggle({ lang, onChange }) {
  return (
    <div className="seg lang-toggle" role="radiogroup" aria-label="Language">
      <button type="button" role="radio" aria-checked={lang === 'en'} className={lang === 'en' ? 'on' : ''} onClick={() => onChange('en')}>EN</button>
      <button type="button" role="radio" aria-checked={lang === 'ur'} className={lang === 'ur' ? 'on urdu-label' : 'urdu-label'} onClick={() => onChange('ur')} lang="ur">اردو</button>
    </div>
  );
}

function Nav({ route, go, variant }) {
  return (
    <nav className={variant === 'bottom' ? 'tabbar' : 'topnav'} aria-label="Pages">
      {PAGES.map((p) => (
        <a key={p.key} href={`#/${p.key}`} className={route === p.key ? 'on' : ''} aria-current={route === p.key ? 'page' : undefined}
          onClick={(e) => { e.preventDefault(); go(p.key); }}>
          <Icon name={p.icon} size={variant === 'bottom' ? 22 : 18} />
          <span>{tr(p.label)}</span>
        </a>
      ))}
    </nav>
  );
}

function PageHead({ icon, title, sub, children }) {
  return (
    <header className="page-head">
      <span className="page-icon"><Icon name={icon} size={24} /></span>
      <div>
        <h1>{tr(title)}</h1>
        {sub && <p>{tr(sub)}</p>}
      </div>
      {children}
    </header>
  );
}

/** The analysis of one holding: numbers and charts first, details folded away. */
function Results({ data, scenario, setScenario, explaining, explainError, onExplain, lang, lastInput, busy, analyze, go }) {
  const report = data.report;
  return (
    <div className="results">
      {/* A large, faint picture of the asset behind the analysis */}
      <div className="asset-watermark" aria-hidden="true" key={report.asset.symbol}>
        <AssetIcon symbol={report.asset.symbol} assetClass={report.asset.assetClass} size={560} />
      </div>
      <ResultHero report={report} />
      <PnlCard report={report} />
      <MarketStrip report={report} />
      <NewsCard symbol={report.asset.symbol} assetClass={report.asset.assetClass} lang={lang} />
      <div className="two-col charts-row">
        <BestTimeChart report={report} onPick={(h) => lastInput && h !== report.position.horizon.key && !busy && analyze({ ...lastInput, horizon: h })} />
        <ScenarioChart report={report} selected={scenario} onSelect={setScenario} />
      </div>
      <div className="two-col">
        <AIInsight report={report} loading={explaining} error={explainError} onRetry={() => onExplain(report)} locked={!!report.registration} lang={lang} />
        <ScorePanel report={report} />
      </div>
      <section className="ladder-wrap" aria-labelledby="ladder-h">
        <div className="panel-head">
          <h2 id="ladder-h">{tr('How your sale would fill')}</h2>
          <span className="provider">{tr('Each step is a buyer at a lower price. Choose a market below to redraw it.')}</span>
        </div>
        <ExitLadder report={report} scenarioKey={scenario} />
      </section>
      <section className="proof-cta">
        <span className="page-icon"><Icon name="chain" size={24} /></span>
        <div>
          <h2>{report.registration ? tr('This report is on Avalanche') : tr('Save tamper-proof proof on Avalanche')}</h2>
          <p>{report.registration ? tr('Verify it or test a tampered copy on the Blockchain page.') : tr('Register this report’s fingerprint with Core wallet. Anyone can verify it later.')}</p>
        </div>
        <button type="button" className="primary" onClick={() => go('blockchain')}>{tr('Open Blockchain page')} <Icon name="arrow" size={16} /></button>
      </section>
      <details className="method scenario-details">
        <summary>{tr('Scenario details and assumptions')}</summary>
        <Scenarios report={report} selected={scenario} onSelect={setScenario} />
      </details>
      <details className="method">
        <summary>{tr('How we calculated this')}</summary>
        <ul>{report.methodology.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        <p className="hint">Methodology v{report.methodology.version}. {report.disclaimer}</p>
      </details>
    </div>
  );
}

export default function App() {
  const [config, setConfig] = useState(null);
  const [bootError, setBootError] = useState('');
  const [data, setData] = useState(null); // { report, fingerprint }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [explaining, setExplaining] = useState(false);
  const [explainError, setExplainError] = useState('');
  const [scenario, setScenario] = useState('normal');
  const [manualMode, setManualMode] = useState('single'); // 'single' | 'compare'
  const [askView, setAskView] = useState(null); // 'report' | 'compare' (what the Ask page shows)
  const [compare, setCompare] = useState(null);
  const [comparing, setComparing] = useState(false);
  const [preset, setPreset] = useState(null);
  const [theme, toggleTheme] = useTheme();
  const [lastInput, setLastInput] = useState(null);
  const [lang, setLang] = useLang();
  setUiLang(lang);
  const langRef = useRef(lang);
  langRef.current = lang;
  const [portfolio, setPortfolio] = useState(null);
  const [pfBusy, setPfBusy] = useState(false);
  const [route, go] = useRoute();

  useEffect(() => {
    api.config().then(setConfig).catch((e) => setBootError(e.message));
  }, []);
  useEffect(() => setError(''), [route]);

  async function explain(report) {
    setExplaining(true);
    setExplainError('');
    try {
      setData(await api.explain(report.id, report, langRef.current));
    } catch (e) {
      setExplainError(e.message);
    } finally {
      setExplaining(false);
    }
  }

  const scrollToResults = () => {
    if (window.matchMedia('(max-width: 880px)').matches) {
      requestAnimationFrame(() => document.querySelector('.results, .compare, .portfolio')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  async function analyze(input) {
    setLastInput(input);
    setBusy(true);
    setError('');
    try {
      const res = await api.analyze(input);
      setData(res);
      setScenario('normal');
      scrollToResults();
      explain(res.report);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  // Switching language re-writes the explanation (unless the report is already sealed on-chain).
  const firstLang = useRef(true);
  useEffect(() => {
    if (firstLang.current) { firstLang.current = false; return; }
    const r = data?.report;
    if (r && !r.registration && !explaining && (r.explanation?.lang || 'en') !== lang) explain(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  async function runCompare(input) {
    setComparing(true);
    setError('');
    try {
      setCompare(await api.compare(input));
      scrollToResults();
    } catch (e) {
      setError(e.message);
    } finally {
      setComparing(false);
    }
  }

  // Ask Gemini: results stay on the Ask page; the Manual form is pre-filled too.
  function onIntent(res) {
    if (res.action === 'analyze') {
      setPreset({ ...res.input, _t: Date.now() });
      setAskView('report');
      analyze(res.input);
    } else if (res.action === 'compare') {
      setAskView('compare');
      runCompare(res.input);
    }
  }

  async function runPortfolio(holdings, horizon) {
    setPfBusy(true);
    setError('');
    try {
      setPortfolio(await api.analyzePortfolio(holdings, horizon, langRef.current));
      scrollToResults();
    } catch (e) {
      setError(e.message);
    } finally {
      setPfBusy(false);
    }
  }

  function openInManual(input) {
    setPreset({ ...input, _t: Date.now() });
    setManualMode('single');
    go('manual');
    analyze(input);
  }
  const openFromPortfolio = (row) => openInManual({ symbol: row.symbol, assetClass: row.assetClass, quantity: row.quantity, horizon: portfolio.horizon || 'now', feeBps: 0, ...(row.buyPrice ? { buyPrice: row.buyPrice } : {}) });
  const openFromCompare = (row) => openInManual({ symbol: row.symbol, assetClass: row.assetClass, valueUsd: compare.valueUsd, horizon: compare.horizon.key, feeBps: 0 });

  const report = data?.report;
  const resultsProps = { data, scenario, setScenario, explaining, explainError, onExplain: explain, lang, lastInput, busy, analyze, go };
  const L = t(lang);
  const errorLine = error && <p className="error-line" role="alert">{error}</p>;
  const loading = (text) => <section className="empty slim"><p className="loading-line">{tr(text)}</p></section>;

  let page;
  if (bootError) {
    page = <p className="error-line" role="alert">Cannot reach the LiquidityLens API: {bootError}. Start it with <code>npm run dev</code> in the project folder.</p>;
  } else if (route === 'ask') {
    page = (
      <div className="page page-ask">
        <PageHead icon="spark" title="Ask Gemini" sub="Say what you hold in your own words. Gemini fills in everything and runs the analysis." />
        <div className="ask-box"><AssistantBar lang={lang} onIntent={onIntent} disabled={!config} large /></div>
        {errorLine}
        {askView === 'compare' ? (comparing ? loading('Loading live market data') : compare && <CompareResults data={compare} onOpen={openFromCompare} />)
          : askView === 'report' ? (busy && !report ? loading('Checking the market…') : report && <Results {...resultsProps} />)
            : null}
      </div>
    );
  } else if (route === 'screenshot') {
    page = (
      <div className="page">
        <PageHead icon="image" title="Screenshot" sub="Upload a screenshot of any trading or wallet app. Gemini Vision reads every holding." />
        <div className="layout">
          <aside className="side"><PortfolioPanel config={config} lang={lang} onAnalyze={runPortfolio} busy={pfBusy} />{errorLine}</aside>
          <main className="main">
            {portfolio ? <PortfolioResults data={portfolio} lang={lang} onOpen={openFromPortfolio} /> : (
              <section className="empty" dir={lang === 'ur' ? 'rtl' : 'ltr'} lang={lang}>
                <p className="greeting"><span className="live-dot" />Gemini Vision</p>
                <h1 className="hero-line">{L.pfEmptyHead}</h1>
                <p>{L.pfEmpty}</p>
                {pfBusy && <p className="loading-line">{L.pfAnalyzing}</p>}
              </section>
            )}
          </main>
        </div>
      </div>
    );
  } else if (route === 'manual') {
    page = (
      <div className="page">
        <PageHead icon="sliders" title="Manual" sub="Pick an asset, enter what you hold and see your real exit, or compare several assets." />
        <div className="layout">
          <aside className="side">
            <div className="seg mode-switch two" role="tablist" aria-label="Mode">
              <button type="button" role="tab" aria-selected={manualMode === 'single'} className={manualMode === 'single' ? 'on' : ''} onClick={() => setManualMode('single')}>{tr('One holding')}</button>
              <button type="button" role="tab" aria-selected={manualMode === 'compare'} className={manualMode === 'compare' ? 'on' : ''} onClick={() => setManualMode('compare')}>{tr('Compare')}</button>
            </div>
            {manualMode === 'single'
              ? <PositionForm config={config} onAnalyze={analyze} busy={busy} preset={preset} />
              : <CompareForm config={config} onCompare={runCompare} busy={comparing} />}
            {errorLine}
          </aside>
          <main className="main">
            {manualMode === 'compare' ? (
              compare ? <CompareResults data={compare} onOpen={openFromCompare} /> : (
                <section className="empty">
                  <h1 className="hero-line">{tr('Same money,')} <span className="grad">{tr('different exits.')}</span></h1>
                  <p>{tr('Choose stocks, crypto and commodities on the left, and an amount in dollars. We sell that amount of each through its market and rank them from easiest to hardest exit.')}</p>
                  {comparing && <p className="loading-line">{tr('Loading live market data')}</p>}
                </section>
              )
            ) : report ? <Results {...resultsProps} /> : (
              <section className="empty">
                <h1 className="hero-line">{tr('The price on your screen is')} <span className="grad">{tr('not what you get')}</span> {tr('when you sell.')}</h1>
                <p>{tr('Choose an asset on the left, enter how much you hold and tap the button.')}</p>
                <p className="hint">{tr('New here? Try the ABC demo token: 1,000 tokens shown at $10 each.')}</p>
                {busy && <p className="loading-line">{tr('Checking the market…')}</p>}
              </section>
            )}
          </main>
        </div>
      </div>
    );
  } else if (route === 'blockchain') {
    page = (
      <div className="page page-chain">
        <PageHead icon="chain" title="Blockchain" sub="Lock a report’s fingerprint on Avalanche, then prove it was never changed." />
        <div className="chain-steps">
          {['Analyze a holding', 'Register its fingerprint with Core wallet', 'Anyone can verify it later'].map((s, i) => (
            <div key={s} className="chain-step"><span>{i + 1}</span><p>{tr(s)}</p></div>
          ))}
        </div>
        {report ? (
          <section className="chain-report">
            <AssetIcon symbol={report.asset.symbol} assetClass={report.asset.assetClass} size={44} />
            <div>
              <strong>{config?.assets?.find((a) => a.symbol === report.asset.symbol)?.name || report.asset.name || report.asset.symbol}</strong>
              <span>{report.id} · {tr('Liquidity score')} {Math.round(report.score.value)}/100</span>
            </div>
            <button type="button" onClick={() => go(askView === 'report' ? 'ask' : 'manual')}>{tr('Back to the analysis')}</button>
          </section>
        ) : (
          <section className="empty slim">
            <p>{tr('No report yet. Analyze a holding first, then come back here to register it.')}</p>
            <div className="empty-actions">
              <button type="button" className="primary" onClick={() => go('ask')}>{tr('Ask Gemini')}</button>
              <button type="button" onClick={() => go('manual')}>{tr('Manual')}</button>
            </div>
          </section>
        )}
        <ReportPanel report={report || null} fingerprint={data?.fingerprint} explanationReady={!!report?.explanation && !explaining} onRegistered={setData} />
      </div>
    );
  } else {
    page = (
      <div className="page page-home">
        <section className="home-hero">
          <p className="greeting"><span className="live-dot" />{tr('{g}. Markets are one click away.', { g: tr(greeting()) })}</p>
          <h1 className="hero-line">{tr('The price on your screen is')} <span className="grad">{tr('not what you get')}</span> {tr('when you sell.')}</h1>
          <p className="home-sub">{tr('See your real exit value, profit or loss, and the best time to sell, for stocks, crypto, gold and oil.')}</p>
        </section>
        <div className="home-cards">
          {[
            ['ask', 'spark', 'Ask Gemini', 'Type or speak: “I have 2 BTC bought at 60,000”.', 'Gemini function calling'],
            ['screenshot', 'image', 'Screenshot', 'Upload your wallet or broker screenshot.', 'Gemini Vision'],
            ['manual', 'sliders', 'Manual', 'Pick an asset and amount yourself, or compare.', 'Live market data'],
            ['blockchain', 'chain', 'Blockchain', 'Lock your report on Avalanche and verify it.', 'Core wallet · Fuji'],
          ].map(([key, icon, title, sub, tag]) => (
            <a key={key} href={`#/${key}`} className={`home-card hc-${key}`} onClick={(e) => { e.preventDefault(); go(key); }}>
              <span className="page-icon"><Icon name={icon} size={26} /></span>
              <strong>{tr(title)}</strong>
              <p>{tr(sub)}</p>
              <span className="hc-foot"><span className="hc-tag">{tag}</span><Icon name="arrow" size={18} /></span>
            </a>
          ))}
        </div>
        <div className="home-assets" aria-label="Supported assets">
          {homeAssets(config?.assets).map((a) => (
            <span key={a.symbol} className="home-asset" title={a.name}><AssetIcon symbol={a.symbol} assetClass={a.assetClass} size={34} /></span>
          ))}
        </div>
      </div>
    );
  }

  return (
    <>
      <Splash />
      <CandleBackdrop />
      <div className="app">
        <header className="top">
          <a className="brand" href="#/" onClick={(e) => { e.preventDefault(); go(''); }}>
            <img src="/logo-mark.svg" width="36" height="36" alt="" />
            <span className="wordmark">Liquidity<span className="wordmark-accent">Lens</span></span>
          </a>
          <Nav route={route} go={go} />
          <div className="status">
            <LangToggle lang={lang} onChange={setLang} />
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
          </div>
        </header>
        {page}
        <footer className="foot">
          <span>{tr('Know what your holding is worth, and what it may cost to leave. Educational estimates only, not investment advice.')}</span>
          <span className="foot-status">
            {config?.gemini?.live && <span className="pill pill-on">{tr('Powered by Gemini')}</span>}
            <span className={`pill ${CHAIN.registry ? 'pill-on' : 'pill-warn'}`}>{CHAIN.registry ? CHAIN.name.replace(' (testnet)', ' testnet') : 'Registry not configured'}</span>
          </span>
        </footer>
      </div>
      <Nav route={route} go={go} variant="bottom" />
    </>
  );
}
