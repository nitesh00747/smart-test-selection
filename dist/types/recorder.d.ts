import type { Browser, Page, TestInfo } from '@playwright/test';
import { type Collector, type Config } from './config.js';
import { type LineRanges, type V8Function } from './coverage.js';
type ServerScript = {
    url: string;
    functions: V8Function[];
};
export type RecordContext = {
    root: string;
    config: Config;
    servers: string[];
};
/** POST <server>/coverage: the coverage since the last call. */
export declare function serverCoverage(server: string): Promise<ServerScript[]>;
/** Run a collector's snapshot command and read its report. */
export declare function collectorCoverage(root: string, c: Collector): Record<string, LineRanges>;
/** Drop whatever ran before (app startup, health checks): nobody's test. */
export declare function drain(ctx: RecordContext): Promise<void>;
export declare function recordTest(ctx: RecordContext, browser: Browser, page: Page, baseURL: string | undefined, testInfo: TestInfo, run: () => Promise<void>): Promise<void>;
export {};
