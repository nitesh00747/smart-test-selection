/**
 * Server coverage for any Node app, without changing its code:
 *
 *   node --import smart-test-selection/node server.js
 *
 * It does nothing unless TIA_RECORD=1 (set by `tia record`), so it is safe to leave in the start command.
 * When recording, it starts V8 precise coverage before the app loads, and opens a small control
 * endpoint that the Playwright fixture calls after each test:
 *
 *   POST http://127.0.0.1:<port>/coverage   -> the coverage since the last call (and resets it)
 *
 * The port is TIA_CONTROL_PORT (default 9339; 0 picks a free one). The address is printed to stderr
 * and, when TIA_CONTROL_FILE is set, written to that file (handy when every worker starts its own app).
 */
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Session } from 'node:inspector/promises';

if (process.env.TIA_RECORD === '1') {
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

  const take = async () => {
    const { result } = (await session.post('Profiler.takePreciseCoverage')) as { result: { url: string; functions: unknown[] }[] };
    // the app's own files: no Node internals, no dependencies
    return result.filter((s) => s.url.startsWith('file:') && !s.url.includes('/node_modules/'));
  };

  const control = createServer(async (req, res) => {
    try {
      if (req.method === 'POST' && req.url === '/coverage') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(await take()));
        return;
      }
      res.writeHead(req.url === '/health' ? 200 : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ tia: true }));
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  control.listen(Number(process.env.TIA_CONTROL_PORT ?? 9339), '127.0.0.1', () => {
    const address = control.address();
    const url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : ''}`;
    process.stderr.write(`tia: coverage control at ${url}\n`);
    if (process.env.TIA_CONTROL_FILE) writeFileSync(process.env.TIA_CONTROL_FILE, url);
  });
  control.unref(); // never keeps the app alive
  control.on('error', (e) => process.stderr.write(`tia: coverage control could not start: ${e.message}\n`));
}
