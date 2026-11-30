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

/** url: the app; control: its coverage endpoint while recording (from smart-test-selection/node) */
export type AppServer = { url: string; control?: string; stop: () => Promise<void> };

export async function startApp(): Promise<AppServer> {
  const recording = process.env.TIA_RECORD === '1';
  // The coverage hook does nothing unless TIA_RECORD=1; port 0: every worker's app gets a free one
  const child: ChildProcess = spawn(process.execPath, ['--import', 'smart-test-selection/node', path.join(ROOT, 'app', 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', TIA_CONTROL_PORT: '0', EXIT_WITH_PARENT: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let control: string | undefined;
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`The app did not start in 15s:\n${output}`)), 15_000);
    const check = () => {
      const app = /running at (http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1];
      control = /tia: coverage control at (http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1];
      if (app && (control || !recording)) {
        clearTimeout(timer);
        resolve(app);
      }
    };
    child.stdout!.on('data', (d) => {
      output += d;
      check();
    });
    child.stderr!.on('data', (d) => {
      output += d;
      check();
    });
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
    control,
    stop: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        process.off('exit', killOnExit);
        child.once('exit', () => resolve());
        child.kill();
      }),
  };
}
