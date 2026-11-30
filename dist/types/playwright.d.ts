import { type TestType } from '@playwright/test';
import { type RecordContext } from './recorder.js';
export type TiaWorkerFixtures = {
    /** Coverage control URLs of the Node servers this worker's tests use (default: .tia.json "servers") */
    tiaServers: string[];
    tiaContext: RecordContext;
};
export type TiaTestFixtures = {
    tiaRecord: void;
};
export declare function withTia<T extends TestType<any, any>>(t: T): T extends TestType<infer A, infer B> ? TestType<A & TiaTestFixtures, B & TiaWorkerFixtures> : never;
export declare const test: TestType<import("@playwright/test").PlaywrightTestArgs & import("@playwright/test").PlaywrightTestOptions & TiaTestFixtures, import("@playwright/test").PlaywrightWorkerArgs & import("@playwright/test").PlaywrightWorkerOptions & TiaWorkerFixtures>;
export { expect } from '@playwright/test';
