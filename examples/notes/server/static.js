import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };

// "/" -> web/index.html, "/styles.css" -> web/styles.css, "/assets/app.js" -> web/dist/app.js
export async function serveStatic(res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.startsWith('/assets/') ? `dist/${urlPath.slice('/assets/'.length)}` : urlPath.slice(1);
  const file = path.normalize(path.join(WEB, rel));
  if (!file.startsWith(WEB + path.sep)) return false;
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}
