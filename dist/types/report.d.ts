/** Reading Playwright's JSON report. */
type Spec = {
    file: string;
    line: number;
    tests: {
        results: {
            status: string;
        }[];
    }[];
};
type Suite = {
    specs?: Spec[];
    suites?: Suite[];
};
/** "file:line" of every failing test in a Playwright JSON report. */
export declare function failingTests(report: {
    suites: Suite[];
}, testDir?: string): string[];
export {};
