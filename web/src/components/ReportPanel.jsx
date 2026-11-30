import { useEffect, useRef, useState } from 'react';
import { CHAIN, registerOnChain, verifyReport, txUrl, addressUrl } from '../lib/chain.js';
import { hashReport } from '../lib/hash.js';
import { api } from '../lib/api.js';
import { short } from '../lib/format.js';
import { tr } from '../lib/i18n.js';

const STATUS_COPY = {
  MATCH: { title: 'Fingerprint matches', body: 'This report is identical to the version registered on Avalanche.', tone: 'keep' },
  MISMATCH: { title: 'Fingerprint does not match', body: 'This report differs from the registered version. It was changed after registration.', tone: 'stress' },
  NOT_REGISTERED: { title: 'Not registered', body: 'No on-chain record exists for this report ID yet.', tone: 'caution' },
};

function download(report) {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${report.id}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Result({ r }) {
  if (!r) return null;
  if (r.error) return <div className="verify-result tone-stress" role="alert"><strong>Could not verify</strong><p>{r.error}</p></div>;
  const c = STATUS_COPY[r.status];
  return (
    <div className={`verify-result tone-${c.tone}`} role="status">
      <strong>{tr(c.title)}{r.label ? `: ${r.label}` : ''}</strong>
      <p>{tr(c.body)}</p>
      {r.tamperNote && <p className="hint">{r.tamperNote}</p>}
      <dl className="hash-pair">
        <div><dt>Report ID</dt><dd>{r.reportId}</dd></div>
        <div><dt>Recomputed hash</dt><dd><code>{r.localHash}</code></dd></div>
        {r.onChainHash && <div><dt>On-chain hash</dt><dd><code>{r.onChainHash}</code></dd></div>}
        {r.timestamp ? <div><dt>Registered</dt><dd>{new Date(r.timestamp * 1000).toLocaleString()} by <a href={addressUrl(r.submitter)} target="_blank" rel="noreferrer">{short(r.submitter, 4)}</a></dd></div> : null}
        {r.metadata && <div><dt>On-chain metadata</dt><dd>{r.metadata}</dd></div>}
      </dl>
    </div>
  );
}

export default function ReportPanel({ report, fingerprint, explanationReady, onRegistered }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [result, setResult] = useState(null);
  const [lookupId, setLookupId] = useState('');
  const [recent, setRecent] = useState([]);
  const fileRef = useRef(null);
  const reg = report?.registration;
  const configured = /^0x[0-9a-fA-F]{40}$/.test(CHAIN.registry);

  useEffect(() => {
    api.reports().then(setRecent).catch(() => {});
  }, [report?.id, reg]);

  async function run(label, fn) {
    setBusy(label);
    setMsg(null);
    try {
      await fn();
    } catch (err) {
      setResult({ error: err.message });
    } finally {
      setBusy('');
    }
  }

  const register = () =>
    run('register', async () => {
      setResult(null);
      const receipt = await registerOnChain({ reportId: report.id, reportHash: fingerprint.reportHash, metadata: fingerprint.metadata });
      const saved = await api.saveRegistration(report.id, receipt, report);
      onRegistered(saved);
      setMsg(tr('Registered. The fingerprint is now on Avalanche.'));
    });

  const verify = (rep, label, tamperNote) =>
    run('verify', async () => {
      const v = await verifyReport(rep);
      setResult({ ...v, reportId: rep.id, label, tamperNote });
    });

  const tamper = () => {
    const t = JSON.parse(JSON.stringify(report));
    const n = t.scenarios.find((s) => s.key === 'normal');
    const before = n.headline.netProceeds;
    n.headline.netProceeds = Math.round((before * 1.05) * 100) / 100;
    verify(t, 'tampered copy', `Simulated edit: normal-market proceeds changed from ${before} to ${n.headline.netProceeds} (+5%). New hash ${short(hashReport(t))}.`);
  };

  async function onFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const rep = JSON.parse(await f.text());
      if (!rep?.id || !rep?.schema) throw new Error('This file is not a LiquidityLens report.');
      verify(rep, f.name);
    } catch (err) {
      setResult({ error: err.message });
    }
  }

  const lookup = (ev) => {
    ev.preventDefault();
    run('verify', async () => {
      const { report: rep } = await api.report(lookupId.trim());
      const v = await verifyReport(rep);
      setResult({ ...v, reportId: rep.id, label: 'stored report' });
    });
  };

  return (
    <section className="report-panel" aria-labelledby="rep-h">
      <div className="panel-head">
        <h2 id="rep-h">{tr('Your tamper-proof record')}</h2>
        <span className="provider">{CHAIN.name}</span>
      </div>
      <p className="hint">
        {tr('Only the report ID, its fingerprint, a timestamp and short metadata go on-chain. Your holdings and the full report stay off-chain. A matching fingerprint proves the report was not changed. It does not prove the market data or analysis was correct.')}
      </p>

      {report && (<>
      <dl className="fingerprint">
        <div><dt>{tr('Report ID')}</dt><dd>{report.id}</dd></div>
        <div><dt>{tr('Fingerprint (keccak256)')}</dt><dd><code>{fingerprint.reportHash}</code></dd></div>
        <div><dt>{tr('On-chain key')}</dt><dd><code>{short(fingerprint.reportIdBytes32, 10)}</code></dd></div>
        <div><dt>{tr('On-chain metadata')}</dt><dd>{fingerprint.metadata}</dd></div>
        <div>
          <dt>{tr('Contract')}</dt>
          <dd>{configured ? <a href={addressUrl(CHAIN.registry)} target="_blank" rel="noreferrer">{short(CHAIN.registry, 6)}</a> : 'Not configured: set VITE_REGISTRY_ADDRESS in web/.env'}</dd>
        </div>
        <div>
          <dt>{tr('Transaction')}</dt>
          <dd>{reg ? <a href={txUrl(reg.txHash)} target="_blank" rel="noreferrer">{short(reg.txHash, 8)}</a> : tr('Not registered yet')}</dd>
        </div>
        <div><dt>{tr('Status')}</dt><dd className={reg ? 'tone-keep' : ''}>{reg ? tr('Registered in block {b}', { b: reg.blockNumber ?? '—' }) : tr('Draft (fingerprint can still change)')}</dd></div>
      </dl>

      <div className="actions">
        {!reg && (
          <button className="primary" onClick={register} disabled={!!busy || !configured || !explanationReady}
            title={!explanationReady ? 'Wait for the explanation so it is included in the fingerprint' : undefined}>
            {tr(busy === 'register' ? 'Confirm in Core wallet…' : 'Register on Avalanche')}
          </button>
        )}
        <button onClick={() => verify(report, 'this report')} disabled={!!busy || !configured}>
          {tr(busy === 'verify' ? 'Checking chain…' : 'Verify this report')}
        </button>
        <button onClick={tamper} disabled={!!busy || !configured || !reg}>{tr('Verify a tampered copy')}</button>
        <button onClick={() => download(report)}>{tr('Download report')}</button>
        <button onClick={() => fileRef.current?.click()} disabled={!configured}>{tr('Verify a saved file')}</button>
      </div>
      {!explanationReady && !reg && <p className="hint">{tr('Registration unlocks once the explanation is ready, so the fingerprint covers it.')}</p>}
      </>)}
      {!report && (
        <div className="actions">
          <button onClick={() => fileRef.current?.click()} disabled={!configured}>{tr('Verify a saved file')}</button>
        </div>
      )}
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onFile} />
      {msg && <p className="ok-text" role="status">{msg}</p>}

      <form className="lookup" onSubmit={lookup}>
        <label>
          <span>{tr('Verify a stored report by ID')}</span>
          <input list="recent-ids" value={lookupId} onChange={(e) => setLookupId(e.target.value)} placeholder="LL-20261128-ABC123" pattern="LL-\d{8}-[A-Z0-9]{6}" />
        </label>
        <datalist id="recent-ids">
          {recent.map((r) => <option key={r.id} value={r.id}>{`${r.symbol}, ${r.riskClass}${r.registered ? ', registered' : ''}`}</option>)}
        </datalist>
        <button type="submit" disabled={!!busy || !configured || !lookupId}>{tr('Look up and verify')}</button>
      </form>

      <Result r={result} />
    </section>
  );
}
