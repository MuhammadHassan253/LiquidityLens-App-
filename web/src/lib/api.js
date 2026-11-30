async function req(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  let body;
  try {
    body = await res.json();
  } catch {
    throw new Error(`Server returned ${res.status}. Is the API running on port 8787?`);
  }
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export const api = {
  config: () => req('/api/config'),
  health: () => req('/api/health'),
  analyze: (input) => req('/api/analyze', { method: 'POST', body: JSON.stringify(input) }),
  compare: (input) => req('/api/compare', { method: 'POST', body: JSON.stringify(input) }),
  explain: (id, report, lang) => req(`/api/reports/${id}/explain`, { method: 'POST', body: JSON.stringify({ report, lang }) }),
  ask: (id, question, history, report, lang) => req(`/api/reports/${id}/ask`, { method: 'POST', body: JSON.stringify({ question, history, report, lang }) }),
  assistant: (message, history, lang) => req('/api/assistant', { method: 'POST', body: JSON.stringify({ message, history, lang }) }),
  scanPortfolio: (image, mimeType) => req('/api/portfolio/scan', { method: 'POST', body: JSON.stringify({ image, mimeType }) }),
  analyzePortfolio: (holdings, horizon, lang) => req('/api/portfolio/analyze', { method: 'POST', body: JSON.stringify({ holdings, horizon, lang }) }),
  news: (symbol, lang) => req(`/api/news/${encodeURIComponent(symbol)}?lang=${lang || 'en'}`),
  report: (id) => req(`/api/reports/${encodeURIComponent(id)}`),
  reports: () => req('/api/reports'),
  saveRegistration: (id, data, report) => req(`/api/reports/${id}/registration`, { method: 'POST', body: JSON.stringify({ ...data, report }) }),
};
