/**
 * The Playwright side, in one import. In your specs (or your own fixtures file):
 *
 *   import { test, expect } from 'smart-test-selection/playwright';
 *
 * or, if you already extend `test`:
 *
 *   import { withTia } from 'smart-test-selection/playwright';
 *   export const test = withTia(base.extend({ ... }));
 *
 * Outside `tia record` it does nothing. While recording, it writes what each test ran (see recorder.ts).
 *
 * Coverage servers come from .tia.json ("servers"). If every worker starts its own app, override the
 * worker fixture `tiaServers` with that worker's control URL.
 */
import path from 'node:path';
import { test as base, type TestType } from '@playwright/test';
import { loadConfig } from './config.ts';
import { drain, recordTest, type RecordContext } from './recorder.ts';

export type TiaWorkerFixtures = {
  /** Coverage control URLs of the Node servers this worker's tests use (default: .tia.json "servers") */
  tiaServers: string[];
  tiaContext: RecordContext;
};
export type TiaTestFixtures = { tiaRecord: void };

const RECORDING = () => process.env.TIA_RECORD === '1';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withTia<T extends TestType<any, any>>(t: T) {
  return (t as unknown as typeof base).extend<TiaTestFixtures, TiaWorkerFixtures>({
    tiaServers: [async ({}, use) => use(loadConfig(path.resolve('.tia.json')).servers), { scope: 'worker', option: true }],
    tiaContext: [
      async ({ tiaServers }, use, workerInfo) => {
        const config = loadConfig(path.resolve('.tia.json'));
        const ctx: RecordContext = { root: process.cwd(), config, servers: tiaServers };
        // One shared server can't tell parallel tests apart: their coverage would mix, and each
        // test's reset would wipe another's. Per-worker servers (tiaServers set per worker) are fine.
        const shared = (tiaServers.length && tiaServers.join() === config.servers.join()) || config.collectors.length > 0;
        if (RECORDING() && shared && workerInfo.config.workers > 1) {
          throw new Error(
            `smart-test-selection: recording with ${workerInfo.config.workers} workers, but the coverage servers in .tia.json are shared by all of them. ` +
              'Record with one worker: "recordArgs": ["--workers=1"] in .tia.json (normal runs stay parallel), or start one app per worker and set tiaServers.',
          );
        }
        if (RECORDING()) await drain(ctx); // startup and health checks are nobody's test
        await use(ctx);
      },
      { scope: 'worker' },
    ],
    tiaRecord: [
      async ({ browser, page, baseURL, tiaContext }, use, testInfo) => {
        if (!RECORDING()) return use();
        await recordTest(tiaContext, browser, page, baseURL, testInfo, () => use());
      },
      { auto: true },
    ],
  }) as unknown as T extends TestType<infer A, infer B> ? TestType<A & TiaTestFixtures, B & TiaWorkerFixtures> : never;
}

export const test = withTia(base);
export { expect } from '@playwright/test';
