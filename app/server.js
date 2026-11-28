/**
 * Bookshop entry point.
 *
 * With TIA_COVERAGE=1 it switches on V8 "precise coverage" for this Node process *before* loading
 * the app, so every server function the tests run is counted. The recorder reads and resets the
 * counts through POST /__tia/coverage after each test.
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

let takeCoverage;
if (process.env.TIA_COVERAGE === '1') {
  const { Session } = await import('node:inspector/promises');
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  const appDir = pathToFileURL(path.dirname(fileURLToPath(import.meta.url))).href;
  // Returns the counts since the last call, and resets them: one call per test gives per-test coverage.
  takeCoverage = async () => {
    const { result } = await session.post('Profiler.takePreciseCoverage');
    return result.filter((s) => s.url.startsWith(appDir) && !s.url.includes('/node_modules/'));
  };
}

// Started by the test fixture: exit when the Playwright worker that started us is gone, even if it
// was killed without the chance to stop us (an orphan's parent becomes another process)
if (process.env.EXIT_WITH_PARENT === '1') {
  const parent = process.ppid;
  setInterval(() => process.ppid !== parent && process.exit(0), 1000).unref();
}

const { startServer } = await import('./server/http.js');
// PORT=0 picks a free port; the line below tells the caller which one (the test fixture reads it)
const server = await startServer({ port: Number(process.env.PORT ?? 3200), takeCoverage, bundle: process.env.BUNDLE === '1' });
console.log(`Bookshop running at http://127.0.0.1:${server.address().port}${takeCoverage ? '  (coverage on)' : ''}${process.env.BUNDLE === '1' ? '  (bundled)' : ''}`);
