import { type FileStructure, type LineRanges, type V8Function } from './coverage.js';
export type RawSourceMap = {
    version: number;
    sources: string[];
    sourceRoot?: string;
    sourcesContent?: (string | null)[];
    mappings: string;
};
/** Decode the "mappings" field (Base64 VLQ). Exported for tests. */
export declare function decodeMappings(mappings: string): {
    genLine: number;
    genCol: number;
    source: number;
    line: number;
    col: number;
}[];
export type MappedFile = {
    lines: LineRanges;
    structure: FileStructure;
};
/**
 * Coverage of a bundle -> coverage of its source files.
 * `mapFile` is the repo-relative path of the .map file; sources resolve relative to it.
 */
export declare function mapBundleCoverage(bundle: string, functions: V8Function[], map: RawSourceMap, mapFile: string): Record<string, MappedFile>;
/** `//# sourceMappingURL=...` at the end of a script, if any. */
export declare function sourceMappingURL(script: string): string | undefined;
