/**
 * One bookshop server per Playwright worker, on a free port.
 *
 * The app keeps carts and reviews in memory, so workers must not share a server. It also makes
 * recording parallel: each worker's server has its own V8 coverage, so per-test server coverage stays
 * exact with any number of workers.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export type AppServer = { url: string; stop: () => Promise<void> };

export async function startApp({ coverage }: { coverage: boolean }): Promise<AppServer> {
  const child: ChildProcess = spawn(process.execPath, [path.join(ROOT, 'app', 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', TIA_COVERAGE: coverage ? '1' : '0', EXIT_WITH_PARENT: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`The app did not start in 15s:\n${output}`)), 15_000);
    child.stdout!.on('data', (d) => {
      output += d;
      const m = /running at (http:\/\/127\.0\.0\.1:\d+)/.exec(output);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    child.stderr!.on('data', (d) => (output += d));
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`The app exited with code ${code} before it started:\n${output}`));
    });
  });
  const killOnExit = () => child.kill();
  process.once('exit', killOnExit); // a crashed worker must not leave its server running
  const res = await fetch(`${url}/api/health`);
  if (!res.ok) throw new Error(`The app at ${url} is not healthy (${res.status})`);
  return {
    url,
    stop: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        process.off('exit', killOnExit);
        child.once('exit', () => resolve());
        child.kill();
      }),
  };
}
