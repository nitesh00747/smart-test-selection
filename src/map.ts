/**
 * The coverage map: for every test, the source lines it executed and the files it loaded, plus the
 * shape of every file (module-level lines, function spans) and the selection config in force.
 * Recorded by a full run (npm run record) at a clean commit, then used by `select`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { mergeRanges, mergeStructure, type FileStructure, type LineRanges } from './coverage.ts';
import { dirtyFiles } from './diff.ts';
import { loadConfig, type Config } from './config.ts';

export const MAP_VERSION = 2;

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
export type Fragment = TestRecord & { version?: number; structure: Record<string, FileStructure>; unmapped?: string[] };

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

export const TIA_DIR = '.tia';
export const FRAGMENTS_DIR = path.join(TIA_DIR, 'fragments');
export const MAP_FILE = path.join(TIA_DIR, 'map.json');

export function writeJson(file: string, data: unknown) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 1));
}

export function readMap(root = process.cwd()): CoverageMap {
  const file = path.join(root, MAP_FILE);
  if (!existsSync(file)) throw new Error(`No coverage map at ${MAP_FILE}. Record one first: npm run record`);
  const map = JSON.parse(readFileSync(file, 'utf8')) as CoverageMap;
  if (map.version !== MAP_VERSION) throw new Error(`${MAP_FILE} is version ${map.version ?? 1}; this tool reads version ${MAP_VERSION}. Record it again: npm run record`);
  return map;
}

/** Recording must describe a commit exactly, or line numbers won't match later diffs. */
export function assertCleanTree(root = process.cwd()) {
  const dirty = dirtyFiles(root);
  if (dirty.length) {
    throw new Error(
      `Uncommitted changes: ${dirty.slice(0, 5).join(', ')}${dirty.length > 5 ? ` and ${dirty.length - 5} more` : ''}.\n` +
        'A map describes one commit, so record from a clean working tree (commit or stash first).',
    );
  }
}

/** Merge the per-test fragments written by the recording fixture into one map. */
export function buildMap(root = process.cwd()): CoverageMap {
  assertCleanTree(root);
  const dir = path.join(root, FRAGMENTS_DIR);
  const names = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  if (!names.length) {
    throw new Error(`Nothing was recorded. Do your tests import { test } from 'smart-test-selection/playwright' (or use withTia)? Check with: npx tia doctor`);
  }

  const tests = new Map<string, TestRecord>();
  const structure: Record<string, FileStructure> = {};
  const runs = new Set<string>();
  const unmapped = new Set<string>();
  for (const name of names) {
    const f = JSON.parse(readFileSync(path.join(dir, name), 'utf8')) as Fragment;
    if (f.version !== MAP_VERSION) {
      // e.g. CI pins one version of the action while the project installed another for the fixture
      throw new Error(`The recording fixture wrote format ${f.version ?? 1}, this tia reads ${MAP_VERSION}: use the same smart-test-selection version for both (package.json and the action's ref)`);
    }
    runs.add(name.split('.')[1] ?? '0');
    for (const u of f.unmapped ?? []) unmapped.add(u);
    for (const [file, s] of Object.entries(f.structure)) structure[file] = mergeStructure(structure[file], s);
    const t = tests.get(f.id);
    if (!t) tests.set(f.id, { id: f.id, title: f.title, file: f.file, line: f.line, files: f.files, assets: f.assets });
    else {
      // The same test recorded again (npm run record -- --repeat-each=2): a union, so a path taken in any run counts
      for (const [file, lines] of Object.entries(f.files)) t.files[file] = mergeRanges(t.files[file] ?? [], lines);
      t.assets = [...new Set([...t.assets, ...f.assets])].sort();
    }
  }
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const map: CoverageMap = {
    version: MAP_VERSION,
    commit,
    createdAt: new Date().toISOString(),
    recordings: runs.size,
    bundle: process.env.BUNDLE === '1',
    tests: [...tests.values()].sort((a, b) => a.id.localeCompare(b.id)),
    structure,
    config: loadConfig(path.join(root, '.tia.json')),
    unmapped: [...unmapped].sort(),
  };
  writeJson(path.join(root, MAP_FILE), map);
  return map;
}

/** All lines any test executed in a file (for `explain` and stats). */
export function linesCoveredInFile(map: CoverageMap, file: string): LineRanges {
  return map.tests.reduce<LineRanges>((acc, t) => (t.files[file] ? mergeRanges(acc, t.files[file]) : acc), []);
}
