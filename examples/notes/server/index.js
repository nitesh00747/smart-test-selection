import { createServer } from 'node:http';
import { addNote, allNotes, deleteNote, summary, toggleNote } from './notes.js';
import { serveStatic } from './static.js';

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

async function body(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const list = url.searchParams.get('list') ?? 'default';
  try {
    if (url.pathname === '/api/notes' && req.method === 'GET') {
      return json(res, 200, { notes: allNotes(list, url.searchParams.get('filter') ?? 'all'), summary: summary(list) });
    }
    if (url.pathname === '/api/notes' && req.method === 'POST') {
      const r = addNote(list, (await body(req)).text);
      return json(res, r.error ? 400 : 201, r);
    }
    const m = /^\/api\/notes\/(\w+)$/.exec(url.pathname);
    if (m && req.method === 'PATCH') {
      const r = toggleNote(list, m[1]);
      return json(res, r.error ? 404 : 200, r);
    }
    if (m && req.method === 'DELETE') {
      const r = deleteNote(list, m[1]);
      return json(res, r.error ? 404 : 200, r);
    }
    if (await serveStatic(res, url.pathname)) return;
    json(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    json(res, 500, { error: 'server error' });
  }
});

const port = Number(process.env.PORT ?? 3300);
server.listen(port, '127.0.0.1', () => console.log(`Notes running at http://127.0.0.1:${port}`));
