/**
 * Test selection: given what changed, which tests can be affected?
 *
 * The rules, in order, for each changed file:
 *   1. on the run-all list (always: .tia.json, dependencies, Playwright config; plus .tia.json's) -> every test
 *   2. ignored (docs), and so are both paths of a rename                                   -> no tests
 *   3. a spec file                                                                          -> that whole file
 *   4. other test code (fixtures, helpers)                                                  -> every test
 *   5. only comments, blank lines or indentation changed                                    -> no tests
 *   6. code the map knows:
 *        a changed line or an insertion at module level (outside every function)            -> every test that loaded the file
 *        changed lines inside functions, or code inserted inside a function                 -> the tests that ran those lines
 *        lines no test ran                                                                   -> no tests (dead or untested code)
 *   7. a stylesheet: a declaration inside a rule some tests used                            -> those tests
 *                    a selector, a brace, or a rule no test used (it could start matching)  -> every test that loaded it
 *   8. an asset (HTML, images) the map knows                                                -> the tests that loaded it
 *   9. a deleted or renamed code file (whatever imports it breaks)                           -> every test
 *  10. anything else (a new file, a file no test touched)                                   -> every test
 *
 * When in doubt it runs more: missing a failing test is worse than running a few extra.
 */
import { existsSync, readFileSync } from 'node:fs';
import { insertionInsideFunction, intersects } from './coverage.ts';
import type { FileChange } from './diff.ts';
import type { CoverageMap, TestRecord } from './map.ts';

export type Config = {
  /** Folder with the Playwright tests */
  testDir: string;
  /** Regex for spec files */
  testMatch: string;
  /** Globs: a change here runs everything (added to the built-in list) */
  runAll: string[];
  /** Globs: a change here runs nothing */
  ignore: string[];
};

/**
 * Always run everything for these, whatever .tia.json says. The tool's own files belong in .tia.json's
 * runAll (here: src/**, scripts/**): that file is on this list, and its content is read from the map,
 * so a change can't loosen its own selection either way.
 */
export const BUILTIN_RUN_ALL = ['.tia.json', 'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'npm-shrinkwrap.json', 'playwright.config.*'];

export const DEFAULT_CONFIG: Config = {
  testDir: 'e2e',
  testMatch: '\\.spec\\.ts$',
  runAll: [],
  ignore: ['**/*.md', 'docs/**'],
};

/** .tia.json, or the defaults when there is none. A broken file is an error, not a silent fallback. */
export function loadConfig(file = '.tia.json'): Config {
  if (!existsSync(file)) return DEFAULT_CONFIG;
  let raw: Partial<Config>;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${(e as Error).message}`);
  }
  for (const key of ['runAll', 'ignore'] as const) {
    if (raw[key] !== undefined && !(Array.isArray(raw[key]) && raw[key]!.every((g) => typeof g === 'string'))) throw new Error(`${file}: "${key}" must be a list of globs`);
  }
  return { ...DEFAULT_CONFIG, ...raw };
}

/** Minimal glob: ** any path, * any name part, ? one character. */
export function globToRegex(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*';
      i += glob[i + 2] === '/' ? 2 : 1;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

const matchesAny = (file: string, globs: string[]) => globs.some((g) => globToRegex(g).test(file));

export type SelectedTest = { test: TestRecord; why: string[] };

export type Selection = {
  /** "all": run the whole suite; "some": run `tests` and `specFiles`; "none": nothing to run */
  mode: 'all' | 'some' | 'none';
  /** Why everything must run, when mode is "all" */
  runAllBecause: string[];
  tests: SelectedTest[];
  /** Spec files to run whole (changed or new spec files) */
  specFiles: string[];
  /** What each changed file contributed, in plain language */
  notes: string[];
  totalTests: number;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const lineWord = (lines: number[]) => (lines.length === 1 ? 'line' : 'lines');

export const fmtLines = (lines: number[]) => {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let j = i;
    while (j + 1 < lines.length && lines[j + 1] === lines[j] + 1) j++;
    out.push(i === j ? `${lines[i]}` : `${lines[i]}-${lines[j]}`);
    i = j;
  }
  return out.join(', ');
};

/**
 * @param config  the selection config. Defaults to the one stored in the map (from the recorded
 *                commit), so a change can't loosen its own selection by editing .tia.json.
 */
export function selectTests(changes: FileChange[], map: CoverageMap, config: Config = map.config ?? DEFAULT_CONFIG): Selection {
  const picked = new Map<string, SelectedTest>();
  const specFiles = new Set<string>();
  const runAllBecause: string[] = [];
  const notes: string[] = [];
  const runAll = [...BUILTIN_RUN_ALL, ...config.runAll];
  const isSpec = (f: string) => f.startsWith(`${config.testDir}/`) && new RegExp(config.testMatch).test(f);
  const pick = (t: TestRecord, why: string) => {
    const entry = picked.get(t.id) ?? { test: t, why: [] };
    if (!entry.why.includes(why)) entry.why.push(why);
    picked.set(t.id, entry);
  };

  for (const c of changes) {
    const file = c.oldFile ?? c.file; // the map knows a renamed file by its old name
    const paths = c.oldFile ? [c.oldFile, c.file] : [c.file];
    const label = c.status === 'renamed' ? `${c.oldFile} -> ${c.file}` : c.file;

    if (paths.some((p) => matchesAny(p, runAll))) {
      runAllBecause.push(`${label} is on the run-all list`);
      continue;
    }
    if (paths.every((p) => matchesAny(p, config.ignore))) {
      notes.push(`${label}: ignored`);
      continue;
    }
    if (paths.some(isSpec)) {
      if (c.status === 'deleted') notes.push(`${label}: spec file deleted, nothing to run`);
      else {
        specFiles.add(c.file);
        notes.push(`${label}: spec file ${c.status}, run the whole file`);
      }
      continue;
    }
    if (paths.some((p) => p.startsWith(`${config.testDir}/`))) {
      runAllBecause.push(`${label} is shared test code (fixtures/helpers)`);
      continue;
    }
    if (c.status === 'modified' && !c.baseLines.length && !c.insertions.length && (c.cosmetic || c.modeOnly)) {
      notes.push(c.cosmetic ? `${label}: only comments, blank lines or indentation changed` : `${label}: no content change (file mode only)`);
      continue;
    }

    const users = map.tests.filter((t) => t.files[file]);
    const loaders = map.tests.filter((t) => t.files[file] || t.assets.includes(file));
    if (users.length && c.status === 'added') {
      runAllBecause.push(`${label} is new`);
      continue;
    }
    if (/\.(m?[jt]sx?|cjs)$/.test(file) && (c.status === 'deleted' || c.status === 'renamed')) {
      // Whatever imports it breaks, and a broken import can stop the whole app from starting
      runAllBecause.push(`${label}: a code file was ${c.status}, so anything that imports it may break`);
      continue;
    }
    if (loaders.length && (c.status === 'deleted' || c.status === 'renamed')) {
      for (const t of loaders) pick(t, `used ${file}, which was ${c.status}`);
      notes.push(`${label}: ${c.status}, ${plural(loaders.length, 'test')} used it`);
      continue;
    }

    if (users.length && file.endsWith('.css')) {
      // Declarations inside a used rule: the tests that used it. Anything structural (a selector, a
      // brace, in the old text or the new): everyone who loaded it.
      const declaration = /^\s*(?:[\w-]+\s*:[^{}]*;?|\/\*.*\*\/)?\s*$/;
      const newRules = c.restructured || c.addedText.some((l) => !declaration.test(l));
      const structural = c.baseLines.filter((n) => !declaration.test(c.baseText[n] ?? '{') || !users.some((t) => intersects(t.files[file], [n]).length));
      const looseInsert = c.insertions.filter((n) => !users.some((t) => intersects(t.files[file], [n, n + 1]).length === 2));
      if (newRules || structural.length || looseInsert.length) {
        for (const t of loaders) pick(t, `${file} changed a selector, a brace or an unused rule${structural.length || looseInsert.length ? ` (line ${fmtLines([...structural, ...looseInsert])})` : ''}, which may match anything`);
        notes.push(`${label}: rule structure changed, ${plural(loaders.length, 'test')} load it`);
      } else {
        let hits = 0;
        for (const t of users) {
          const hit = [...intersects(t.files[file], c.baseLines), ...c.insertions.filter((n) => intersects(t.files[file], [n, n + 1]).length === 2)];
          if (hit.length) {
            pick(t, `${file} ${lineWord(hit)} ${fmtLines(hit)} changed, in a rule this test used`);
            hits++;
          }
        }
        notes.push(`${label}: declarations changed in rules used by ${plural(hits, 'test')}`);
      }
      continue;
    }

    if (users.length) {
      const structure = map.structure[file];
      // A change that adds or removes braces can move code out of a function: judge it as module-level
      const moduleLines = !structure || c.restructured ? c.baseLines : intersects(structure.moduleLines, c.baseLines);
      const moduleInserts = c.insertions.filter((n) => c.restructured || !insertionInsideFunction(structure, n));
      // A server module whose top level ran *during* a test was imported lazily (await import()):
      // it then stays loaded for every later test on that server, so nobody can say who depends on it
      const lazy = structure?.runtime === 'server' && !!structure.loadedDuringTest;
      if ((moduleLines.length || moduleInserts.length) && lazy) {
        runAllBecause.push(`${label}: module-level change in a server module that is loaded lazily, during tests, so any later test may depend on it`);
        continue;
      }
      if (moduleLines.length || moduleInserts.length) {
        const where = [...moduleLines.map((n) => `line ${n}`), ...moduleInserts.map((n) => `new code after line ${n}`)].join(', ');
        // Module-level code runs when the file loads: for every test that loaded it, called or not
        for (const t of loaders) pick(t, `${file} changed at module level (${where}), which runs for everything that loads the file`);
        notes.push(`${label}: module-level change, ${plural(loaders.length, 'test')} load the file`);
        continue;
      }
      const lines = [...new Set([...c.baseLines, ...c.insertions.flatMap((n) => [n, n + 1])])].sort((a, b) => a - b);
      let hits = 0;
      for (const t of users) {
        const hit = intersects(t.files[file], lines);
        if (hit.length) {
          pick(t, `${file} ${lineWord(hit)} ${fmtLines(hit)} changed, and this test ran ${hit.length === 1 ? 'it' : 'them'}`);
          hits++;
        }
      }
      notes.push(
        hits > 0
          ? `${label}: ${lineWord(lines)} ${fmtLines(lines)} changed, run by ${plural(hits, 'test')}`
          : `${label}: ${lineWord(lines)} ${fmtLines(lines)} changed, but no test runs ${lines.length === 1 ? 'it' : 'them'} (untested or dead code)`,
      );
      continue;
    }

    if (loaders.length) {
      for (const t of loaders) pick(t, `loads ${file}, which changed`);
      notes.push(`${label}: asset loaded by ${plural(loaders.length, 'test')}`);
      continue;
    }

    runAllBecause.push(
      c.status === 'added' ? `${label} is new and no test is known to use it` : `${label} changed but no recorded test touched it, so its impact is unknown`,
    );
  }

  const totalTests = map.tests.length;
  if (runAllBecause.length > 0) return { mode: 'all', runAllBecause, tests: [], specFiles: [], notes, totalTests };
  const tests = [...picked.values()].filter((p) => !specFiles.has(p.test.file)).sort((a, b) => a.test.id.localeCompare(b.test.id));
  const mode = tests.length || specFiles.size ? 'some' : 'none';
  return { mode, runAllBecause, tests, specFiles: [...specFiles].sort(), notes, totalTests };
}

/** Arguments for `npx playwright test ...`: whole spec files, then file:line for single tests. */
export function playwrightArgs(sel: Selection): string[] {
  if (sel.mode !== 'some') return [];
  return [...sel.specFiles, ...sel.tests.map((t) => `${t.test.file}:${t.test.line}`)];
}

/** "file:line" of every test the selection runs (for audits and experiments). */
export function selectedKeys(sel: Selection, map: CoverageMap): Set<string> {
  const key = (t: TestRecord) => `${t.file}:${t.line}`;
  if (sel.mode === 'all') return new Set(map.tests.map(key));
  return new Set([...sel.tests.map((t) => key(t.test)), ...map.tests.filter((t) => sel.specFiles.includes(t.file)).map(key)]);
}
