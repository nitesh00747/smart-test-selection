/** Reading Playwright's JSON report. */
/**
 * One test in one project. `status` is Playwright's verdict over all its attempts: "expected",
 * "unexpected", "flaky" (failed, then passed on a retry) or "skipped". `results` has one entry per
 * attempt.
 */
type Test = {
    status?: string;
    results: {
        status: string;
    }[];
};
type Spec = {
    file: string;
    line: number;
    tests: Test[];
};
type Suite = {
    specs?: Spec[];
    suites?: Suite[];
};
/**
 * "file:line" of every failing test in a Playwright JSON report. A test that failed and then passed
 * on a retry is flaky, not failing: Playwright passes the run, so it doesn't count here either.
 */
export declare function failingTests(report: {
    suites: Suite[];
}, testDir?: string): string[];
/** "file:line" of every test that failed at first and passed on a retry, and failed in no project. */
export declare function flakyTests(report: {
    suites: Suite[];
}, testDir?: string): string[];
export {};
