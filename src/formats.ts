/**
 * Coverage reports from back ends that aren't Node (Java, .NET, Python, Go...), read as
 * "file -> executed lines". Used by collectors (see config.ts): a command that dumps the coverage
 * since its last run and resets it, before and after each test.
 *
 *   LCOV       (Istanbul, c8, coverage.py --lcov, Go via gcov2lcov...)   SF: / DA:line,hits
 *   Cobertura  (Coverlet, dotnet-coverage, coverage.py xml, ...)         <class filename> <line number hits>
 *   JaCoCo XML (Java)                                                     <package name> <sourcefile name> <line nr ci>
 *
 * These formats have no function boundaries, so a change in such a file selects every test that ran
 * any line of it (file level). Safe, and still far less than the whole suite.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { toRanges, type LineRanges } from './coverage.ts';
import type { CoverageFormat } from './config.ts';

type Lines = Record<string, number[]>;

const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];

export function parseLcov(text: string): Lines {
  const out: Lines = {};
  let file = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('SF:')) file = line.slice(3);
    else if (line.startsWith('DA:') && file) {
      const [n, hits] = line.slice(3).split(',');
      if (Number(hits) > 0) (out[file] ??= []).push(Number(n));
    } else if (line === 'end_of_record') file = '';
  }
  return out;
}

export function parseCobertura(xml: string): { lines: Lines; sources: string[] } {
  const sources = [...xml.matchAll(/<source>([^<]*)<\/source>/g)].map((m) => m[1].trim());
  const lines: Lines = {};
  // each <class filename="..."> ... </class>; method lines repeat class lines, so a Set dedupes
  for (const m of xml.matchAll(/<class\b([^>]*)>([\s\S]*?)<\/class>/g)) {
    const file = attr(m[1], 'filename');
    if (!file) continue;
    for (const l of m[2].matchAll(/<line\b([^>]*?)\/?>/g)) {
      if (Number(attr(l[1], 'hits')) > 0) (lines[file] ??= []).push(Number(attr(l[1], 'number')));
    }
  }
  return { lines, sources };
}

export function parseJacoco(xml: string): Lines {
  const lines: Lines = {};
  for (const pkg of xml.matchAll(/<package\b([^>]*)>([\s\S]*?)<\/package>/g)) {
    const dir = attr(pkg[1], 'name') ?? '';
    for (const sf of pkg[2].matchAll(/<sourcefile\b([^>]*)>([\s\S]*?)<\/sourcefile>/g)) {
      const file = dir ? `${dir}/${attr(sf[1], 'name')}` : String(attr(sf[1], 'name'));
      for (const l of sf[2].matchAll(/<line\b([^>]*?)\/?>/g)) {
        if (Number(attr(l[1], 'ci')) > 0) (lines[file] ??= []).push(Number(attr(l[1], 'nr')));
      }
    }
  }
  return lines;
}

/**
 * A report -> project-relative files with executed lines. Paths in reports are absolute, or relative
 * to a source root; each is tried until the file exists in the project.
 */
export function readReport(format: CoverageFormat, text: string, root: string, sourceRoots: string[] = []): Record<string, LineRanges> {
  let lines: Lines;
  let roots = sourceRoots;
  if (format === 'lcov') lines = parseLcov(text);
  else if (format === 'jacoco') lines = parseJacoco(text);
  else {
    const c = parseCobertura(text);
    lines = c.lines;
    roots = [...sourceRoots, ...c.sources];
  }
  const out: Record<string, LineRanges> = {};
  for (const [file, ns] of Object.entries(lines)) {
    const candidates = path.isAbsolute(file) ? [file] : ['', ...roots].map((r) => path.resolve(root, r, file));
    const found = candidates.find((c) => existsSync(c));
    if (!found) continue;
    const rel = path.relative(root, found).split(path.sep).join('/');
    if (rel.startsWith('..')) continue; // outside the project
    out[rel] = toRanges(ns);
  }
  return out;
}
