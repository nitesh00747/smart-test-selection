import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { login, logout, userFor } from './auth.js';
import { genres, getBook, listBooks } from './catalog.js';
import { addItem, lines, setQuantity } from './cart.js';
import { getOrder, placeOrder } from './orders.js';
import { quote } from './pricing.js';
import { addReview, averageRating, listReviews } from './reviews.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.map': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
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

const tokenOf = (req) => /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie ?? '')?.[1];

// Bundle mode (BUNDLE=1): the browser gets one esbuild bundle with a source map instead of the modules
const BUNDLED = { '/js/main.js': 'dist/main.js', '/js/main.js.map': 'dist/main.js.map' };

async function serveStatic(res, urlPath, bundle) {
  const rel = urlPath === '/' ? 'index.html' : bundle && BUNDLED[urlPath] ? BUNDLED[urlPath] : urlPath.slice(1);
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, { error: 'not found' });
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch {
    send(res, 404, { error: 'not found' });
  }
}

export function startServer({ port, takeCoverage, bundle = false }) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const p = url.pathname;
    const m = req.method ?? 'GET';
    try {
      if (p === '/__tia/coverage' && m === 'POST' && takeCoverage) return send(res, 200, await takeCoverage());
      if (p === '/api/health') return send(res, 200, { ok: true });

      if (p === '/api/login' && m === 'POST') {
        const b = await body(req);
        const r = login(String(b.username ?? ''), String(b.password ?? ''));
        if (r.error) return send(res, 401, r);
        return send(res, 200, { name: r.name }, { 'set-cookie': `sid=${r.token}; Path=/; HttpOnly; SameSite=Lax` });
      }
      if (p === '/api/logout' && m === 'POST') {
        logout(tokenOf(req));
        return send(res, 200, { ok: true }, { 'set-cookie': 'sid=; Path=/; Max-Age=0' });
      }
      if (p === '/api/books' && m === 'GET') {
        return send(res, 200, { books: listBooks({ q: url.searchParams.get('q') ?? '', genre: url.searchParams.get('genre') ?? '' }), genres: genres() });
      }
      let match;
      if ((match = /^\/api\/books\/(\w+)$/.exec(p)) && m === 'GET') {
        const book = getBook(match[1]);
        if (!book) return send(res, 404, { error: 'No such book.' });
        return send(res, 200, { book, reviews: listReviews(book.id), average: averageRating(book.id) });
      }

      // Everything below needs a logged-in user
      if (p.startsWith('/api/')) {
        const user = userFor(tokenOf(req));
        if (!user) return send(res, 401, { error: 'Please log in.' });

        if (p === '/api/me') return send(res, 200, { name: user.name });
        if ((match = /^\/api\/books\/(\w+)\/reviews$/.exec(p)) && m === 'POST') {
          const b = await body(req);
          const r = addReview(match[1], user.name, Number(b.rating), b.text);
          return send(res, r.error ? 400 : 201, r);
        }
        if (p === '/api/cart' && m === 'GET') {
          const items = lines(user.username);
          return send(res, 200, { items, quote: quote(items, url.searchParams.get('code') ?? '') });
        }
        if (p === '/api/cart' && m === 'POST') {
          const b = await body(req);
          const r = addItem(user.username, String(b.bookId ?? ''), Number(b.qty ?? 1));
          return send(res, r.error ? 400 : 200, r);
        }
        if (p === '/api/cart' && m === 'PUT') {
          const b = await body(req);
          return send(res, 200, setQuantity(user.username, String(b.bookId ?? ''), Number(b.qty)));
        }
        if (p === '/api/orders' && m === 'POST') {
          const b = await body(req);
          const r = placeOrder(user.username, b.code);
          return send(res, r.error ? 400 : 201, r);
        }
        if ((match = /^\/api\/orders\/([\w-]+)$/.exec(p)) && m === 'GET') {
          const order = getOrder(user.username, match[1]);
          return order ? send(res, 200, order) : send(res, 404, { error: 'No such order.' });
        }
        return send(res, 404, { error: 'not found' });
      }
      return serveStatic(res, p, bundle);
    } catch (e) {
      console.error(e);
      send(res, 500, { error: 'server error' });
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
