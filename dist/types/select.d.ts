/**
 * Test selection: given what changed, which tests can be affected?
 *
 * The rules, in order, for each changed file:
 *   1. on the run-all list (always: .tia.json, dependencies, Playwright config; plus .tia.json's) -> every test
 *   2. ignored (docs), and so are both paths of a rename                                   -> no tests
 *   3. a spec file                                                                          -> that whole file
 *   4. other test code (fixtures, helpers)                                                  -> every test
 *   5. only comments, blank lines or indentation changed                                    -> no tests
 *   6. code the map knows:
 *        a changed line or an insertion at module level (outside every function)            -> every test that loaded the file
 *        changed lines inside functions, or code inserted inside a function                 -> the tests that ran those lines
 *        lines no test ran                                                                   -> no tests (dead or untested code)
 *   7. a stylesheet: a declaration inside a rule some tests used                            -> those tests
 *                    a selector, a brace, or a rule no test used (it could start matching)  -> every test that loaded it
 *   8. an asset (HTML, images) the map knows                                                -> the tests that loaded it
 *   9. a deleted or renamed code file (whatever imports it breaks)                           -> every test
 *  10. anything else (a new file, a file no test touched)                                   -> every test
 *
 * When in doubt it runs more: missing a failing test is worse than running a few extra.
 */
import { type Config } from './config.js';
import type { FileChange } from './diff.js';
import type { CoverageMap, TestRecord } from './map.js';
/**
 * Always run everything for these, whatever .tia.json says. The tool's own files belong in .tia.json's
 * runAll (here: src/**, scripts/**): that file is on this list, and its content is read from the map,
 * so a change can't loosen its own selection either way.
 */
export declare const BUILTIN_RUN_ALL: string[];
/** Minimal glob: ** any path, * any name part, ? one character. */
export declare function globToRegex(glob: string): RegExp;
export type SelectedTest = {
    test: TestRecord;
    why: string[];
};
export type Selection = {
    /** "all": run the whole suite; "some": run `tests` and `specFiles`; "none": nothing to run */
    mode: 'all' | 'some' | 'none';
    /** Why everything must run, when mode is "all" */
    runAllBecause: string[];
    tests: SelectedTest[];
    /** Spec files to run whole (changed or new spec files) */
    specFiles: string[];
    /** What each changed file contributed, in plain language */
    notes: string[];
    totalTests: number;
};
export declare const fmtLines: (lines: number[]) => string;
/**
 * @param config  the selection config. Defaults to the one stored in the map (from the recorded
 *                commit), so a change can't loosen its own selection by editing .tia.json.
 */
export { DEFAULT_CONFIG, loadConfig, type Config } from './config.js';
export declare function selectTests(changes: FileChange[], map: CoverageMap, config?: Config): Selection;
/** Arguments for `npx playwright test ...`: whole spec files, then file:line for single tests. */
export declare function playwrightArgs(sel: Selection): string[];
/** "file:line" of every test the selection runs (for audits and experiments). */
export declare function selectedKeys(sel: Selection, map: CoverageMap): Set<string>;
