export type ServeMapping = {
    /** URL path prefix, e.g. "/assets/" */
    url: string;
    /** Project folder those URLs come from, e.g. "web/dist/" */
    dir: string;
    /** File for a URL that ends in "/" (default index.html) */
    index?: string;
};
export type CoverageFormat = 'lcov' | 'cobertura' | 'jacoco';
/** A back end that isn't Node: a command that writes the coverage since its last run, then resets it. */
export type Collector = {
    name: string;
    /** Shell command; {out} is replaced by the file to write. Run before each test (to reset) and after it. */
    snapshot: string;
    format: CoverageFormat;
    /** Folders that source paths in the report are relative to (e.g. "src/main/java") */
    sourceRoots?: string[];
};
export type Config = {
    /** Folder with the Playwright tests */
    testDir: string;
    /** Regex for spec files */
    testMatch: string;
    /** Globs: a change here runs everything (added to the built-in list) */
    runAll: string[];
    /** Globs: a change here runs nothing */
    ignore: string[];
    /** URL prefix -> project folder, to turn browser script and stylesheet URLs into files */
    serve: ServeMapping[];
    /** Coverage control URLs of Node servers started with --import smart-test-selection/node */
    servers: string[];
    /** Coverage commands for other back ends */
    collectors: Collector[];
    /** Extra Playwright arguments for `tia record` (e.g. --workers=1 when tests share one server) */
    recordArgs: string[];
};
export declare const DEFAULT_CONFIG: Config;
/** .tia.json, or the defaults when there is none. A broken file is an error, not a silent fallback. */
export declare function loadConfig(file?: string): Config;
/** Project file for a URL path, by the longest matching `serve` prefix. Undefined when nothing maps it. */
export declare function fileForUrl(serve: ServeMapping[], urlPath: string): string | undefined;
