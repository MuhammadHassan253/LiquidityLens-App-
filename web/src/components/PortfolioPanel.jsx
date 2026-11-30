import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { t, dirOf } from '../lib/i18n.js';
import { tr } from '../lib/i18n.js';

/** Shrink to at most 1600 px and re-encode as JPEG so uploads stay small (serverless body limit). */
async function toJpegDataUrl(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('That file is not an image we can read. Use PNG, JPG or WebP.'));
      i.src = url;
    });
    const scale = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.92);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const blank = () => ({ id: Math.random().toString(36).slice(2), symbol: 'BTCUSDT', quantity: '', buyPrice: '', supported: true });

export default function PortfolioPanel({ config, lang, onAnalyze, busy }) {
  const L = t(lang);
  const assets = (config?.assets || []).filter((a) => a.assetClass !== 'demo');
  const [preview, setPreview] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState(null);
  const [rows, setRows] = useState([]);
  const [horizon, setHorizon] = useState('now');
  const fileRef = useRef(null);

  async function scan(blob) {
    setError('');
    setFound(null);
    setScanning(true);
    try {
      const dataUrl = await toJpegDataUrl(blob);
      setPreview(dataUrl);
      const res = await api.scanPortfolio(dataUrl, 'image/jpeg');
      setFound(res);
      setRows(res.holdings.map((h) => ({
        id: Math.random().toString(36).slice(2),
        symbol: h.symbol || h.ticker,
        name: h.name,
        supported: h.supported,
        quantity: h.quantity ? String(h.quantity) : h.valueUsd ? '' : '',
        valueUsd: h.valueUsd,
        buyPrice: h.buyPrice ? String(h.buyPrice) : '',
      })));
    } catch (e) {
      setError(e.message);
    } finally {
      setScanning(false);
    }
  }

  // Paste a screenshot straight from the clipboard.
  useEffect(() => {
    function onPaste(e) {
      const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
      if (item) {
        e.preventDefault();
        scan(item.getAsFile());
      }
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  async function sample() {
    const blob = await fetch('/sample-portfolio.png').then((r) => r.blob());
    scan(blob);
  }

  const update = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const usable = rows.filter((r) => r.supported && (Number(r.quantity) > 0 || Number(r.valueUsd) > 0));

  function submit(e) {
    e.preventDefault();
    onAnalyze(
      rows.map((r) => ({
        symbol: r.symbol,
        name: r.name,
        ...(Number(r.quantity) > 0 ? { quantity: Number(r.quantity) } : r.valueUsd ? { valueUsd: r.valueUsd } : {}),
        ...(Number(r.buyPrice) > 0 ? { buyPrice: Number(r.buyPrice) } : {}),
      })),
      horizon,
    );
  }

  return (
    <form className="position-form portfolio-panel" onSubmit={submit} dir={dirOf(lang)} lang={lang}>
      <div>
        <h2>{L.pfTitle}</h2>
        <p className="hint">{L.pfSub}</p>
      </div>

      <div
        className={`dropzone ${scanning ? 'busy' : ''}`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) scan(f);
        }}
      >
        {preview ? <img src={preview} alt="Your screenshot" /> : (
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="2" /><path d="m4 18 5-5 4 4 3-3 4 4" /></svg>
        )}
        <div className="dz-text">
          <button type="button" className="primary" onClick={() => fileRef.current?.click()} disabled={scanning}>{L.pfDrop}</button>
          <span>{L.pfOr}</span>
          <button type="button" className="link" onClick={sample} disabled={scanning}>{L.pfSample}</button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && scan(e.target.files[0])} />
      </div>
      {scanning && <p className="loading-line">{L.pfReading}</p>}
      {error && <p className="error-line" role="alert">{error}</p>}
      {found && <p className="hint">{L.pfFound(found.holdings.length, found.sourceApp)}</p>}

      {rows.length > 0 && (
        <div className="holdings" dir="ltr">
          <div className="holding head" aria-hidden="true"><span>{L.pfAsset}</span><span>{L.pfQty}</span><span>{L.pfBuy}</span><span /></div>
          {rows.map((r) => (
            <div className={`holding ${r.supported ? '' : 'unsupported'}`} key={r.id}>
              {r.supported ? (
                <select value={r.symbol} onChange={(e) => update(r.id, { symbol: e.target.value })} aria-label={L.pfAsset}>
                  {assets.map((a) => <option key={a.symbol} value={a.symbol}>{a.symbol.replace(/USDT$/, '')} · {a.name}</option>)}
                </select>
              ) : (
                <span className="unsup" title={L.pfUnsupported}>{r.name || r.symbol}<small>{L.pfUnsupported}</small></span>
              )}
              <input type="number" min="0" step="any" inputMode="decimal" value={r.quantity} placeholder={r.valueUsd ? `$${r.valueUsd}` : '0'} onChange={(e) => update(r.id, { quantity: e.target.value })} aria-label={L.pfQty} disabled={!r.supported} />
              <input type="number" min="0" step="any" inputMode="decimal" value={r.buyPrice} placeholder="—" onChange={(e) => update(r.id, { buyPrice: e.target.value })} aria-label={L.pfBuy} disabled={!r.supported} />
              <button type="button" className="x" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} aria-label={L.pfRemove}>×</button>
            </div>
          ))}
        </div>
      )}
      <button type="button" className="link add-row" onClick={() => setRows((rs) => [...rs, blank()])}>+ {L.pfAdd}</button>

      {rows.length > 0 && (
        <>
          <div className="horizons" role="radiogroup" aria-label="Horizon">
            {(config?.horizons || []).map((h) => (
              <label key={h.key} className={`chip ${horizon === h.key ? 'on' : ''}`}>
                <input type="radio" name="pf-h" value={h.key} checked={horizon === h.key} onChange={() => setHorizon(h.key)} />
                {tr(h.key === 'now' ? 'Right now' : h.label.replace('Within ', ''))}
              </label>
            ))}
          </div>
          <button type="submit" className="primary" disabled={busy || !usable.length}>{busy ? L.pfAnalyzing : L.pfAnalyze}</button>
        </>
      )}
    </form>
  );
}
