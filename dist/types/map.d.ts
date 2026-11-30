import { type FileStructure, type LineRanges } from './coverage.js';
import { type Config } from './config.js';
export declare const MAP_VERSION = 2;
export type TestRecord = {
    /** Stable id: spec file + title path */
    id: string;
    title: string;
    /** Spec file, relative to the project */
    file: string;
    /** Line of the test in its spec file, for `playwright test file:line` */
    line: number;
    /** Code files -> lines this test executed (browser and server); stylesheets -> lines of rules it used */
    files: Record<string, LineRanges>;
    /** Files this test loaded without line coverage: HTML, images, scripts of extra pages or workers */
    assets: string[];
};
/** One recorded test window, as the recorder writes it */
export type Fragment = TestRecord & {
    version?: number;
    structure: Record<string, FileStructure>;
    unmapped?: string[];
};
export type CoverageMap = {
    version: typeof MAP_VERSION;
    /** The commit the map describes. `select` diffs against it. */
    commit: string;
    createdAt: string;
    /** How many recordings were merged (more recordings catch more timing-dependent paths) */
    recordings: number;
    /** Recorded with the front end bundled (BUNDLE=1) */
    bundle?: boolean;
    tests: TestRecord[];
    /** Module-level lines and function spans per code file */
    structure: Record<string, FileStructure>;
    /** The selection config at that commit. A pull request can't loosen it: it's read from here. */
    config: Config;
    /** URLs the browser loaded that no `serve` mapping turns into a file (`tia doctor` reports them) */
    unmapped?: string[];
};
export declare const TIA_DIR = ".tia";
export declare const FRAGMENTS_DIR: string;
export declare const MAP_FILE: string;
export declare function writeJson(file: string, data: unknown): void;
export declare function readMap(root?: string): CoverageMap;
/** Recording must describe a commit exactly, or line numbers won't match later diffs. */
export declare function assertCleanTree(root?: string): void;
/** Merge the per-test fragments written by the recording fixture into one map. */
export declare function buildMap(root?: string): CoverageMap;
/** All lines any test executed in a file (for `explain` and stats). */
export declare function linesCoveredInFile(map: CoverageMap, file: string): LineRanges;
