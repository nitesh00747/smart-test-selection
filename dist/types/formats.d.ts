import { type LineRanges } from './coverage.js';
import type { CoverageFormat } from './config.js';
type Lines = Record<string, number[]>;
export declare function parseLcov(text: string): Lines;
export declare function parseCobertura(xml: string): {
    lines: Lines;
    sources: string[];
};
export declare function parseJacoco(xml: string): Lines;
/**
 * A report -> project-relative files with executed lines. Paths in reports are absolute, or relative
 * to a source root; each is tried until the file exists in the project.
 */
export declare function readReport(format: CoverageFormat, text: string, root: string, sourceRoots?: string[]): Record<string, LineRanges>;
export {};
