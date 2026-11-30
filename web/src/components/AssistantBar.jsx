import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { t, dirOf } from '../lib/i18n.js';

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

function callText(fc) {
  if (!fc) return '';
  const args = Object.entries(fc.args || {})
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : typeof v === 'string' ? `"${v}"` : v}`)
    .join(', ');
  return `${fc.name}({ ${args} })`;
}

export default function AssistantBar({ lang, onIntent, disabled, large = false }) {
  const L = t(lang);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(null);
  const [history, setHistory] = useState([]);
  const [listening, setListening] = useState(false);
  const recRef = useRef(null);

  useEffect(() => () => recRef.current?.abort?.(), []);

  async function send(message) {
    const m = (message ?? text).trim();
    if (!m || busy) return;
    setBusy(true);
    setLast(null);
    try {
      const res = await api.assistant(m, history, lang);
      setLast(res);
      setHistory((h) => [...h, { role: 'user', content: m }, { role: 'assistant', content: res.reply }].slice(-8));
      if (res.action === 'analyze' || res.action === 'compare') {
        setText('');
        onIntent(res);
      }
    } catch (e) {
      setLast({ action: 'error', reply: e.message });
    } finally {
      setBusy(false);
    }
  }

  function listen() {
    if (!SR) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new SR();
    rec.lang = lang === 'ur' ? 'ur-PK' : 'en-US';
    rec.interimResults = true;
    rec.onresult = (e) => {
      const said = Array.from(e.results).map((r) => r[0].transcript).join(' ');
      setText(said);
      if (e.results[e.results.length - 1].isFinal) send(said);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <section className={`assistant ${large ? 'large' : ''}`} aria-labelledby="assistant-h" dir={dirOf(lang)} lang={lang}>
      <div className="assistant-head">
        <span className="gemini-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M12 1.5c.6 5.6 4.9 9.9 10.5 10.5-5.6.6-9.9 4.9-10.5 10.5C11.4 16.9 7.1 12.6 1.5 12 7.1 11.4 11.4 7.1 12 1.5Z" /></svg>
        </span>
        <div>
          <h2 id="assistant-h">{L.askTitle}</h2>
          <p>{L.askSub}</p>
        </div>
      </div>
      <form
        className="assistant-form"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          rows={large ? 3 : 2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={L.askPlaceholder}
          aria-label={L.askTitle}
          maxLength={1000}
          disabled={disabled}
        />
        <div className="assistant-actions">
          {SR && (
            <button type="button" className={`mic ${listening ? 'on' : ''}`} onClick={listen} aria-pressed={listening} disabled={disabled}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>
              {listening ? L.listening : L.listen}
            </button>
          )}
          <button type="submit" className="primary go" disabled={busy || !text.trim() || disabled}>
            {busy ? L.askThinking : L.askSend}
          </button>
        </div>
      </form>
      {!last && !busy && (
        <div className="examples">
          {L.examples.map((ex) => (
            <button key={ex} type="button" className="example" onClick={() => send(ex)} disabled={disabled}>{ex}</button>
          ))}
        </div>
      )}
      {last && (
        <div className={`assistant-reply ${last.action === 'error' ? 'is-error' : ''}`} role="status">
          <p>{last.reply}</p>
          {last.functionCall && (
            <p className="fn-call" dir="ltr">
              <span>{L.calledTool}</span> <code>{callText(last.functionCall)}</code>
            </p>
          )}
          {last.via === 'parser' && last.action !== 'reply' && <p className="hint">{L.parserNote}</p>}
        </div>
      )}
    </section>
  );
}
