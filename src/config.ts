/**
 * .tia.json: everything about a project the tool needs to know. `tia init` writes a first version.
 *
 * {
 *   "testDir": "tests",                         // where the Playwright specs are
 *   "serve": [{ "url": "/assets/", "dir": "web/dist/" }, { "url": "/", "dir": "web/" }],
 *                                               // which folder each URL prefix is served from
 *   "servers": ["http://127.0.0.1:9339"],       // Node apps started with --import smart-test-selection/node
 *   "collectors": [...],                        // other back ends (Java, .NET): see docs/ADOPT.md
 *   "recordArgs": ["--workers=1"],              // extra Playwright arguments for `tia record`
 *   "runAll": ["server/config/**"],             // a change here runs every test
 *   "ignore": ["**\/*.md", "docs/**"]           // a change here runs no test
 * }
 */
import { existsSync, readFileSync } from 'node:fs';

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

export const DEFAULT_CONFIG: Config = {
  testDir: 'e2e',
  testMatch: '\\.spec\\.[jt]s$',
  runAll: [],
  ignore: ['**/*.md', 'docs/**'],
  serve: [],
  servers: [],
  collectors: [],
  recordArgs: [],
};

const isStringList = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** .tia.json, or the defaults when there is none. A broken file is an error, not a silent fallback. */
export function loadConfig(file = '.tia.json'): Config {
  if (!existsSync(file)) return DEFAULT_CONFIG;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${(e as Error).message}`);
  }
  for (const key of ['runAll', 'ignore', 'servers', 'recordArgs'] as const) {
    if (raw[key] !== undefined && !isStringList(raw[key])) throw new Error(`${file}: "${key}" must be a list of strings`);
  }
  for (const key of ['testDir', 'testMatch'] as const) {
    if (raw[key] !== undefined && typeof raw[key] !== 'string') throw new Error(`${file}: "${key}" must be a string`);
  }
  if (raw.serve !== undefined && !(Array.isArray(raw.serve) && raw.serve.every((s) => typeof s?.url === 'string' && typeof s?.dir === 'string'))) {
    throw new Error(`${file}: "serve" must be a list of { "url": "/prefix/", "dir": "folder/" }`);
  }
  if (
    raw.collectors !== undefined &&
    !(Array.isArray(raw.collectors) && raw.collectors.every((c) => typeof c?.name === 'string' && typeof c?.snapshot === 'string' && ['lcov', 'cobertura', 'jacoco'].includes(c?.format)))
  ) {
    throw new Error(`${file}: every collector needs "name", "snapshot" (a command with {out}) and "format" (lcov, cobertura or jacoco)`);
  }
  return { ...DEFAULT_CONFIG, ...(raw as Partial<Config>) };
}

/** Project file for a URL path, by the longest matching `serve` prefix. Undefined when nothing maps it. */
export function fileForUrl(serve: ServeMapping[], urlPath: string): string | undefined {
  const m = [...serve].sort((a, b) => b.url.length - a.url.length).find((s) => urlPath.startsWith(s.url));
  if (!m) return undefined;
  let rest = urlPath.slice(m.url.length);
  try {
    rest = decodeURIComponent(rest);
  } catch {
    // a malformed escape: keep the URL as it is
  }
  if (rest === '' || rest.endsWith('/')) rest += m.index ?? 'index.html';
  const dir = m.dir.replace(/\/+$/, '');
  return dir ? `${dir}/${rest}` : rest;
}
