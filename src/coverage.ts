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

export type V8Range = { startOffset: number; endOffset: number; count: number };
export type V8Function = { functionName: string; ranges: V8Range[]; isBlockCoverage?: boolean };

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
export function topLevelRan(source: string, functions: V8Function[]): boolean {
  return functions.some((f) => isTopLevel(f, source.length) && f.ranges[0].count > 0);
}

/** Character offset where each line starts. */
export function lineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

/** 1-based line of a character offset. */
export function lineOf(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

const isTopLevel = (fn: V8Function, length: number) =>
  fn.ranges.length > 0 && fn.ranges[0].startOffset === 0 && fn.ranges[0].endOffset >= length - 1;

/** Per character: how often it ran (-1 = no range covers it). */
export function charCounts(source: string, functions: V8Function[]): Int32Array {
  const counts = new Int32Array(source.length).fill(-1);
  for (const fn of functions) {
    for (const r of fn.ranges) counts.fill(r.count, Math.max(0, r.startOffset), Math.min(r.endOffset, source.length));
  }
  return counts;
}

/** Per character: is it inside a function (other than the script's top level)? */
export function insideFunction(source: string, functions: V8Function[]): Uint8Array {
  const inside = new Uint8Array(source.length);
  for (const fn of functions) {
    if (isTopLevel(fn, source.length) || !fn.ranges.length) continue;
    const r = fn.ranges[0];
    inside.fill(1, Math.max(0, r.startOffset), Math.min(r.endOffset, source.length));
  }
  return inside;
}

/** Lines that have at least one executed, non-whitespace character. */
export function executedLines(source: string, functions: V8Function[]): LineRanges {
  const counts = charCounts(source, functions);
  const starts = lineStarts(source);
  const lines: number[] = [];
  for (let line = 0; line < starts.length; line++) {
    const to = line + 1 < starts.length ? starts[line + 1] : source.length;
    for (let i = starts[line]; i < to; i++) {
      if (counts[i] > 0 && !/\s/.test(source[i])) {
        lines.push(line + 1);
        break;
      }
    }
  }
  return toRanges(lines);
}

/**
 * Module-level lines and function spans. A function V8 never compiled is not reported, so its body
 * looks module-level: that only makes selection run more tests, never fewer.
 */
export function structureOf(source: string, functions: V8Function[]): FileStructure {
  const inside = insideFunction(source, functions);
  const starts = lineStarts(source);
  const moduleLines: number[] = [];
  for (let line = 0; line < starts.length; line++) {
    const to = line + 1 < starts.length ? starts[line + 1] : source.length;
    for (let i = starts[line]; i < to; i++) {
      if (!inside[i] && !/\s/.test(source[i])) {
        moduleLines.push(line + 1);
        break;
      }
    }
  }
  const fns = functions
    .filter((f) => f.ranges.length && !isTopLevel(f, source.length))
    .map((f): [number, number] => [lineOf(starts, f.ranges[0].startOffset), lineOf(starts, Math.max(f.ranges[0].startOffset, f.ranges[0].endOffset - 1))]);
  return { moduleLines: toRanges(moduleLines), functions: dedupeSpans(fns) };
}

/** Lines of a stylesheet inside rules the page used (Chromium CSS coverage). */
export function cssUsedLines(text: string, ranges: { start: number; end: number }[]): LineRanges {
  const starts = lineStarts(text);
  const lines: number[] = [];
  for (const r of ranges) for (let n = lineOf(starts, r.start); n <= lineOf(starts, Math.max(r.start, r.end - 1)); n++) lines.push(n);
  return toRanges(lines);
}

export function dedupeSpans(spans: [number, number][]): [number, number][] {
  const seen = new Set<string>();
  return spans
    .filter(([s, e]) => !seen.has(`${s}:${e}`) && seen.add(`${s}:${e}`))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/**
 * Combine what two recordings saw of the same file. A recording only knows the functions V8 reported
 * in it, so each one over-reports module-level lines: the intersection is still a safe superset.
 */
export function mergeStructure(a: FileStructure | undefined, b: FileStructure): FileStructure {
  if (!a) return b;
  const inA = (n: number) => a.moduleLines.some(([s, e]) => n >= s && n <= e);
  const common: number[] = [];
  for (const [s, e] of b.moduleLines) for (let n = s; n <= e; n++) if (inA(n)) common.push(n);
  const runtime = a.runtime ?? b.runtime;
  const lazy = a.loadedDuringTest || b.loadedDuringTest;
  return { moduleLines: toRanges(common), functions: dedupeSpans([...a.functions, ...b.functions]), ...(runtime ? { runtime } : {}), ...(lazy ? { loadedDuringTest: true } : {}) };
}

/** [1,2,3,7,8] -> [[1,3],[7,8]] */
export function toRanges(lines: number[]): LineRanges {
  const sorted = [...new Set(lines)].sort((a, b) => a - b);
  const out: LineRanges = [];
  for (const n of sorted) {
    const last = out[out.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out;
}

export function mergeRanges(a: LineRanges, b: LineRanges): LineRanges {
  const lines: number[] = [];
  for (const [s, e] of [...a, ...b]) for (let n = s; n <= e; n++) lines.push(n);
  return toRanges(lines);
}

export function intersects(ranges: LineRanges, lines: number[]): number[] {
  return lines.filter((n) => ranges.some(([s, e]) => n >= s && n <= e));
}

/** Is a new line inserted after base line `after` inside a function body (not at module level)? */
export function insertionInsideFunction(structure: FileStructure | undefined, after: number): boolean {
  return !!structure?.functions.some(([s, e]) => s <= after && e >= after + 1);
}
