/**
 * V8 coverage -> "which source lines did this test execute", and the shape of each file.
 *
 * Both Chromium (page.coverage) and Node (inspector Profiler.takePreciseCoverage) report the same
 * shape: per script, a list of functions; per function, ranges of character offsets with a count.
 * Ranges are nested: the first one is the whole function, later ones are blocks inside it (an
 * if-branch, a loop body) with their own count. A later range overrides the earlier ones for its
 * span, so an unused branch inside a used function shows up as count 0.
 *
 * The first entry of every script is the script itself (the "top-level function"). Characters that
 * belong to it but to no other function are module-level code: imports, constants, top-level
 * statements. That code runs once, when the file loads, for everyone who uses the file.
 */
export type V8Range = {
    startOffset: number;
    endOffset: number;
    count: number;
};
export type V8Function = {
    functionName: string;
    ranges: V8Range[];
    isBlockCoverage?: boolean;
};
/** Line ranges, 1-based and inclusive: [[3, 7], [12, 12]] */
export type LineRanges = [number, number][];
/** What a file looks like, independent of which test ran it */
export type FileStructure = {
    /** Lines with module-level code (code outside every function) */
    moduleLines: LineRanges;
    /** First and last line of every function V8 reported */
    functions: [number, number][];
    /** Server code stays loaded across tests; browser code is loaded again by every page */
    runtime?: 'server' | 'browser';
    /** The file's top level ran during a test (imported lazily, not at startup) */
    loadedDuringTest?: boolean;
};
/** Did the script's top level run in this coverage window (it was loaded during it)? */
export declare function topLevelRan(source: string, functions: V8Function[]): boolean;
/** Character offset where each line starts. */
export declare function lineStarts(source: string): number[];
/** 1-based line of a character offset. */
export declare function lineOf(starts: number[], offset: number): number;
/** Per character: how often it ran (-1 = no range covers it). */
export declare function charCounts(source: string, functions: V8Function[]): Int32Array;
/** Per character: is it inside a function (other than the script's top level)? */
export declare function insideFunction(source: string, functions: V8Function[]): Uint8Array;
/** Lines that have at least one executed, non-whitespace character. */
export declare function executedLines(source: string, functions: V8Function[]): LineRanges;
/**
 * Module-level lines and function spans. A function V8 never compiled is not reported, so its body
 * looks module-level: that only makes selection run more tests, never fewer.
 */
export declare function structureOf(source: string, functions: V8Function[]): FileStructure;
/** Lines of a stylesheet inside rules the page used (Chromium CSS coverage). */
export declare function cssUsedLines(text: string, ranges: {
    start: number;
    end: number;
}[]): LineRanges;
export declare function dedupeSpans(spans: [number, number][]): [number, number][];
/**
 * Combine what two recordings saw of the same file. A recording only knows the functions V8 reported
 * in it, so each one over-reports module-level lines: the intersection is still a safe superset.
 */
export declare function mergeStructure(a: FileStructure | undefined, b: FileStructure): FileStructure;
/** [1,2,3,7,8] -> [[1,3],[7,8]] */
export declare function toRanges(lines: number[]): LineRanges;
export declare function mergeRanges(a: LineRanges, b: LineRanges): LineRanges;
export declare function intersects(ranges: LineRanges, lines: number[]): number[];
/** Is a new line inserted after base line `after` inside a function body (not at module level)? */
export declare function insertionInsideFunction(structure: FileStructure | undefined, after: number): boolean;
