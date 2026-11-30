const list = new URLSearchParams(location.search).get('list') ?? 'default';
const q = (extra = '') => `?list=${encodeURIComponent(list)}${extra}`;

async function call(method, path, body) {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return res.json();
}

export const api = {
  notes: (filter) => call('GET', `/api/notes${q(`&filter=${filter}`)}`),
  add: (text) => call('POST', `/api/notes${q()}`, { text }),
  toggle: (id) => call('PATCH', `/api/notes/${id}${q()}`),
  remove: (id) => call('DELETE', `/api/notes/${id}${q()}`),
};
