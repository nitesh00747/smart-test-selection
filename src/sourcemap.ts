/**
 * Bundled front ends (Vite, webpack, esbuild): the browser runs one bundle, but the diff is about
 * source files. A source map links positions in the bundle to positions in the sources, so coverage
 * of the bundle can be read back as coverage of each source file.
 *
 * Every mapping segment says "bundle line:column comes from source file line:column". A source line
 * counts as executed when a segment of it points at executed bundle code, and as module-level when a
 * segment points at bundle code outside every function (bundlers hoist each module's top level to
 * the bundle's top level, so this survives bundling).
 */
import path from 'node:path';
import { charCounts, dedupeSpans, insideFunction, lineStarts, toRanges, type FileStructure, type LineRanges, type V8Function } from './coverage.ts';

export type RawSourceMap = { version: number; sources: string[]; sourceRoot?: string; sourcesContent?: (string | null)[]; mappings: string };
type Segment = { genOffset: number; source: number; line: number };

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Decode the "mappings" field (Base64 VLQ). Exported for tests. */
export function decodeMappings(mappings: string): { genLine: number; genCol: number; source: number; line: number; col: number }[] {
  const out: { genLine: number; genCol: number; source: number; line: number; col: number }[] = [];
  let source = 0;
  let line = 0;
  let col = 0;
  let genLine = 0;
  for (const group of mappings.split(';')) {
    let genCol = 0;
    for (const seg of group.split(',')) {
      if (!seg) continue;
      const values: number[] = [];
      let value = 0;
      let shift = 0;
      for (const ch of seg) {
        const digit = B64.indexOf(ch);
        if (digit < 0) throw new Error(`Bad source map character "${ch}"`);
        value += (digit & 31) << shift;
        if (digit & 32) shift += 5;
        else {
          values.push(value & 1 ? -(value >>> 1) : value >>> 1);
          value = 0;
          shift = 0;
        }
      }
      genCol += values[0];
      if (values.length >= 4) {
        source += values[1];
        line += values[2];
        col += values[3];
        out.push({ genLine, genCol, source, line, col });
      }
    }
    genLine++;
  }
  return out;
}

export type MappedFile = { lines: LineRanges; structure: FileStructure };

/**
 * Coverage of a bundle -> coverage of its source files.
 * `mapFile` is the repo-relative path of the .map file; sources resolve relative to it.
 */
export function mapBundleCoverage(bundle: string, functions: V8Function[], map: RawSourceMap, mapFile: string): Record<string, MappedFile> {
  const starts = lineStarts(bundle);
  const counts = charCounts(bundle, functions);
  const inside = insideFunction(bundle, functions);
  // A sourceRoot is taken as relative to the project (set it when the map is served from another
  // URL than its location on disk); without one, sources are relative to the map file.
  const sourcePaths = map.sources.map((s) => path.posix.normalize(map.sourceRoot ? path.posix.join(map.sourceRoot, s) : path.posix.join(path.posix.dirname(mapFile), s)));
  const segments: Segment[] = decodeMappings(map.mappings)
    .filter((s) => s.genLine < starts.length)
    .map((s) => ({ genOffset: starts[s.genLine] + s.genCol, source: s.source, line: s.line + 1 }));

  const executed = new Map<number, number[]>();
  const moduleLevel = new Map<number, number[]>();
  const push = (m: Map<number, number[]>, k: number, from: number, to = from) => {
    const list = m.get(k) ?? m.set(k, []).get(k)!;
    for (let n = from; n <= to; n++) list.push(n);
  };
  // Minified code maps only where tokens start, so lines inside a multi-line token (a template
  // literal with HTML in it) have no segment. Between two consecutive segments of the same source,
  // the lines in between belong to the first one's token: they ran when it ran.
  const ordered = segments.filter((s) => s.genOffset < bundle.length && !/\s/.test(bundle[s.genOffset])).sort((a, b) => a.genOffset - b.genOffset);
  ordered.forEach((s, i) => {
    const next = ordered[i + 1];
    const to = next && next.source === s.source && next.line > s.line ? next.line - 1 : s.line;
    if (counts[s.genOffset] > 0) push(executed, s.source, s.line, to);
    if (!inside[s.genOffset]) push(moduleLevel, s.source, s.line, to);
  });

  // Function spans: the first and last source line mapped inside each bundle function
  const spans = new Map<number, [number, number][]>();
  const sorted = [...segments].sort((a, b) => a.genOffset - b.genOffset);
  for (const fn of functions) {
    const r = fn.ranges[0];
    if (!r || (r.startOffset === 0 && r.endOffset >= bundle.length - 1)) continue;
    const within = sorted.filter((s) => s.genOffset >= r.startOffset && s.genOffset < r.endOffset);
    if (!within.length) continue;
    const src = within[0].source;
    const lines = within.filter((s) => s.source === src).map((s) => s.line);
    (spans.get(src) ?? spans.set(src, []).get(src)!).push([Math.min(...lines), Math.max(...lines)]);
  }

  // A source line with no mapping at all (an import, an `export` keyword: gone from the bundle) is
  // unknown, so it counts as module-level: a change there selects every test that loads the file.
  const mapped = new Map<number, Set<number>>();
  ordered.forEach((s, i) => {
    const next = ordered[i + 1];
    const to = next && next.source === s.source && next.line > s.line ? next.line - 1 : s.line;
    const set = mapped.get(s.source) ?? mapped.set(s.source, new Set()).get(s.source)!;
    for (let n = s.line; n <= to; n++) set.add(n);
  });
  map.sourcesContent?.forEach((content, i) => {
    if (content == null) return;
    const total = content.split('\n').length;
    for (let n = 1; n <= total; n++) if (!mapped.get(i)?.has(n)) push(moduleLevel, i, n);
  });

  const out: Record<string, MappedFile> = {};
  sourcePaths.forEach((file, i) => {
    if (file.includes('node_modules/')) return; // dependency changes are on the run-all list
    out[file] = {
      lines: toRanges(executed.get(i) ?? []),
      structure: { moduleLines: toRanges(moduleLevel.get(i) ?? []), functions: dedupeSpans(spans.get(i) ?? []) },
    };
  });
  return out;
}

/** `//# sourceMappingURL=...` at the end of a script, if any. */
export function sourceMappingURL(script: string): string | undefined {
  return /\/\/[#@] sourceMappingURL=(\S+)\s*$/.exec(script)?.[1];
}

