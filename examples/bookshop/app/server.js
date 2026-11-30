/**
 * Bookshop entry point. Nothing here knows about test selection: coverage comes from starting it with
 *   node --import smart-test-selection/node app/server.js
 * (the test fixture does that; see e2e/app-server.ts).
 */

// Started by the test fixture: exit when the Playwright worker that started us is gone, even if it
// was killed without the chance to stop us (an orphan's parent becomes another process)
if (process.env.EXIT_WITH_PARENT === '1') {
  const parent = process.ppid;
  setInterval(() => process.ppid !== parent && process.exit(0), 1000).unref();
}

const { startServer } = await import('./server/http.js');
// PORT=0 picks a free port; the line below tells the caller which one (the test fixture reads it)
const server = await startServer({ port: Number(process.env.PORT ?? 3200), bundle: process.env.BUNDLE === '1' });
console.log(`Bookshop running at http://127.0.0.1:${server.address().port}${process.env.BUNDLE === '1' ? '  (bundled)' : ''}`);
