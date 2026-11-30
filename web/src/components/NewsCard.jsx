import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { t, dirOf } from '../lib/i18n.js';

export default function NewsCard({ symbol, assetClass, lang }) {
  const L = t(lang);
  const [state, setState] = useState({});
  const [asked, setAsked] = useState(false);

  // A new asset starts closed again: news costs a Gemini + Google Search call, so it runs on request.
  useEffect(() => { setAsked(false); setState({}); }, [symbol]);

  useEffect(() => {
    if (assetClass === 'demo' || !asked) return undefined;
    let live = true;
    setState({ loading: true });
    api.news(symbol, lang)
      .then((d) => live && setState({ data: d }))
      .catch((e) => live && setState({ error: e.message }));
    return () => { live = false; };
  }, [symbol, assetClass, lang, asked]);

  if (assetClass === 'demo') return null;
  const d = state.data;
  if (!asked) {
    return (
      <section className="news-card news-ask" dir={dirOf(lang)} lang={lang}>
        <div>
          <h2>{L.newsTitle}</h2>
          <p className="hint">{L.newsAskSub}</p>
        </div>
        <button type="button" className="primary" onClick={() => setAsked(true)}>{L.newsAsk}</button>
      </section>
    );
  }
  if (state.error) {
    return (
      <section className="news-card" aria-labelledby="news-h">
        <div className="panel-head"><h2 id="news-h">{L.newsTitle}</h2><span className="provider">{L.newsVia}</span></div>
        <p className="hint">{state.error}</p>
        <button type="button" className="link" onClick={() => { setAsked(false); setTimeout(() => setAsked(true), 0); }}>{L.newsRetry}</button>
      </section>
    );
  }
  return (
    <section className="news-card" aria-labelledby="news-h" aria-busy={!!state.loading} dir={dirOf(lang)} lang={lang}>
      <div className="panel-head">
        <h2 id="news-h">{L.newsTitle}</h2>
        <span className="provider" dir="ltr">
          {d?.via === 'gemini+google-news' ? 'Gemini + Google News' : d?.via === 'google-news' ? 'Google News' : L.newsVia}
          {d?.cached ? ' · cached' : ''}
        </span>
      </div>
      {state.loading && (
        <div className="news-skeleton" aria-label={L.newsLoading}>
          <p className="loading-line">{L.newsLoading}</p>
          <span /><span /><span />
        </div>
      )}
      {d && (
        <>
          <span className={`mood mood-${d.mood}`}>{L.mood[d.mood] || d.mood}</span>
          <ol className="news-points" dir={dirOf(lang)} lang={lang}>
            {d.points.map((p, i) => <li key={i}>{p}</li>)}
          </ol>
          {d.sources?.length > 0 && (
            <div className="news-sources" dir="ltr">
              <span>{L.newsSources}:</span>
              {d.sources.map((s) => (
                <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a>
              ))}
            </div>
          )}
          {d.searchEntryPoint && (
            <iframe
              className="search-chips"
              title="Google Search suggestions"
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              srcDoc={`<base target="_blank">${d.searchEntryPoint}`}
            />
          )}
        </>
      )}
    </section>
  );
}
