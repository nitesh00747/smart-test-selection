import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FileChange } from '../src/diff.ts';
import type { LineRanges } from '../src/coverage.ts';
import type { CoverageMap, TestRecord } from '../src/map.ts';
import { DEFAULT_CONFIG, globToRegex, playwrightArgs, selectTests, selectedKeys } from '../src/select.ts';

const t = (id: string, files: TestRecord['files'], assets: string[] = [], file = 'e2e/a.spec.ts', line = 1): TestRecord => ({ id, title: id, file, line, files, assets });

// pricing.js: lines 1-3 constants, 5-20 quote(), 30-35 discount(); 22 is module-level, 25 a dead function
const MAP: CoverageMap = {
  version: 2,
  commit: 'abc',
  createdAt: '',
  recordings: 1,
  config: { ...DEFAULT_CONFIG, runAll: ['src/**', 'scripts/**'], ignore: ['**/*.md', 'docs/**'] },
  structure: {
    'app/pricing.js': { moduleLines: [[1, 3], [5, 5], [22, 22], [30, 30]], functions: [[5, 20], [24, 26], [30, 35]] },
    'app/format.js': { moduleLines: [[1, 1]], functions: [[2, 5]] },
    'app/catalog.js': { moduleLines: [[1, 1]], functions: [[2, 9]] },
  },
  tests: [
    t('tax', { 'app/pricing.js': [[5, 20]], 'app/format.js': [[2, 5]], 'app/style.css': [[1, 4]] }, ['app/index.html'], 'e2e/checkout.spec.ts', 10),
    t('discount', { 'app/pricing.js': [[5, 12], [30, 35]], 'app/format.js': [[2, 5]], 'app/style.css': [[1, 4], [10, 14]] }, ['app/index.html'], 'e2e/checkout.spec.ts', 20),
    t('search', { 'app/catalog.js': [[2, 9]] }, ['app/index.html', 'app/logo.svg', 'app/style.css', 'app/format.js'], 'e2e/catalog.spec.ts', 5),
  ],
};
const ch = (file: string, over: Partial<FileChange> = {}): FileChange => ({ file, status: 'modified', baseLines: [], insertions: [], baseText: {}, cosmetic: 0, addedText: [], restructured: false, ...over });
const mod = (file: string, baseLines: number[], baseText: Record<number, string> = {}) => ch(file, { baseLines, baseText });
const ids = (changes: FileChange[], map = MAP) => {
  const s = selectTests(changes, map);
  return s.mode === 'some' ? s.tests.map((x) => x.test.id) : s.mode;
};

test('a changed line inside a function selects only the tests that ran it', () => {
  assert.deepEqual(ids([mod('app/pricing.js', [33])]), ['discount']);
  assert.deepEqual(ids([mod('app/pricing.js', [11])]), ['discount', 'tax']);
});

test('a line no test ran selects nothing', () => {
  assert.equal(ids([mod('app/pricing.js', [25])]), 'none');
});

test('a module-level line selects every test that loaded the file, even ones that ran none of its functions', () => {
  assert.deepEqual(ids([mod('app/pricing.js', [2])]), ['discount', 'tax']);
  assert.deepEqual(ids([mod('app/format.js', [1])]), ['discount', 'search', 'tax'], 'search loaded format.js (in a bundle) without running it');
});

test('finding 4: code inserted after a function, at module level, selects every loader', () => {
  // after line 20 (end of quote) is outside every function
  assert.deepEqual(ids([ch('app/pricing.js', { insertions: [20] })]), ['discount', 'tax']);
  // inside quote: only the tests that ran the lines around it
  assert.deepEqual(ids([ch('app/pricing.js', { insertions: [15] })]), ['tax']);
  // top of the file
  assert.deepEqual(ids([ch('app/pricing.js', { insertions: [0] })]), ['discount', 'tax']);
});

test('finding 1: a change cannot loosen its own selection through .tia.json', () => {
  assert.equal(ids([mod('.tia.json', [3]), mod('app/pricing.js', [33])]), 'all', '.tia.json is always run-all');
  // the config comes from the map, not from the working tree
  const loose = { ...MAP, config: { ...MAP.config, ignore: ['**'] } };
  assert.equal(ids([mod('package.json', [1])], loose), 'all', 'run-all wins over ignore');
});

test('finding 2: a change to the tool itself runs everything', () => {
  assert.equal(ids([mod('src/select.ts', [100])]), 'all');
  assert.equal(ids([mod('scripts/record.ts', [1])]), 'all');
});

test('finding 3: a rename is ignored only when both paths are ignored', () => {
  assert.equal(ids([ch('docs/old/catalog.js', { status: 'renamed', oldFile: 'app/catalog.js' })]), 'all');
  assert.deepEqual(ids([ch('docs/logo.svg', { status: 'renamed', oldFile: 'app/logo.svg' })]), ['search']);
  assert.equal(ids([ch('docs/b.md', { status: 'renamed', oldFile: 'docs/a.md' })]), 'none');
  assert.equal(ids([ch('docs/package.json', { status: 'renamed', oldFile: 'package.json' })]), 'all');
});

test('comment-only and mode-only changes select nothing; a binary change is a change', () => {
  const s = selectTests([ch('app/pricing.js', { cosmetic: 2 })], MAP);
  assert.equal(s.mode, 'none');
  assert.match(s.notes[0], /only comments/);
  assert.equal(ids([ch('app/pricing.js', { modeOnly: true })]), 'none');
  assert.deepEqual(ids([ch('app/logo.svg')]), ['search'], 'binary: no hunks, but the content changed');
});

test('stylesheets: a declaration inside a used rule selects its users; selectors and unused rules select every loader', () => {
  assert.deepEqual(ids([mod('app/style.css', [12], { 12: '  color: red;' })]), ['discount']);
  assert.deepEqual(ids([mod('app/style.css', [10], { 10: '.card {' })]), ['discount', 'search', 'tax']);
  assert.deepEqual(ids([mod('app/style.css', [20], { 20: '  color: red;' })]), ['discount', 'search', 'tax'], 'line 20 is in a rule nobody used');
  assert.deepEqual(ids([ch('app/style.css', { insertions: [2] })]), ['discount', 'tax'], 'a new declaration inside a used rule');
});

test('assets select the tests that loaded them', () => {
  assert.deepEqual(ids([mod('app/logo.svg', [])]), ['search']);
  assert.deepEqual(ids([mod('app/logo.svg', [3])]), ['search']);
});

test('unknown and new files run everything', () => {
  assert.equal(ids([mod('app/new-module.js', [1])]), 'all');
  assert.equal(ids([ch('app/x.js', { status: 'added' })]), 'all');
});

test('ignore list', () => {
  assert.equal(ids([mod('docs/notes.md', [1])]), 'none');
  assert.deepEqual(ids([mod('README.md', [1]), mod('app/pricing.js', [33])]), ['discount']);
});

test('a changed spec file runs that whole file; other test code runs everything', () => {
  const s = selectTests([mod('e2e/catalog.spec.ts', [3])], MAP);
  assert.deepEqual([s.mode, s.specFiles], ['some', ['e2e/catalog.spec.ts']]);
  assert.equal(ids([mod('e2e/fixtures.ts', [3])]), 'all');
});

test('a deleted or renamed code file runs everything (its importers break); an asset selects its loaders', () => {
  assert.equal(ids([ch('app/catalog.js', { status: 'deleted' })]), 'all');
  assert.equal(ids([ch('app/shop.js', { oldFile: 'app/catalog.js', status: 'renamed' })]), 'all');
  assert.deepEqual(ids([ch('app/logo.svg', { status: 'deleted' })]), ['search']);
});

test('a file with no recorded structure is treated as all module-level', () => {
  const map = { ...MAP, structure: {} };
  assert.deepEqual(ids([mod('app/pricing.js', [33])], map), ['discount', 'tax']);
});

test('playwright arguments and selected keys', () => {
  const s = selectTests([mod('e2e/checkout.spec.ts', [1]), mod('app/catalog.js', [4]), mod('app/pricing.js', [11])], MAP);
  assert.deepEqual(playwrightArgs(s), ['e2e/checkout.spec.ts', 'e2e/catalog.spec.ts:5']);
  assert.deepEqual([...selectedKeys(s, MAP)].sort(), ['e2e/catalog.spec.ts:5', 'e2e/checkout.spec.ts:10', 'e2e/checkout.spec.ts:20']);
});

test('globToRegex', () => {
  assert.ok(globToRegex('**/*.md').test('README.md'));
  assert.ok(globToRegex('**/*.md').test('docs/a/b.md'));
  assert.ok(globToRegex('docs/**').test('docs/x/y.png'));
  assert.ok(!globToRegex('app/*.js').test('app/sub/x.js'));
  assert.ok(globToRegex('playwright.config.*').test('playwright.config.ts'));
});

test('finding R4: a broken .tia.json is an error, a missing one means defaults', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { loadConfig } = await import('../src/select.ts');
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-cfg-'));
  assert.deepEqual(loadConfig(path.join(dir, 'none.json')), DEFAULT_CONFIG);
  writeFileSync(path.join(dir, 'bad.json'), '{ "runAll": [');
  assert.throws(() => loadConfig(path.join(dir, 'bad.json')), /not valid JSON/);
  writeFileSync(path.join(dir, 'wrong.json'), '{ "runAll": "src/**" }');
  assert.throws(() => loadConfig(path.join(dir, 'wrong.json')), /must be a list/);
});

test('finding R5: a module-level change in a lazily imported server module runs everything', () => {
  const map: CoverageMap = {
    ...MAP,
    // the first test imported it lazily: V8 saw the file's top level run inside that test
    structure: { ...MAP.structure, 'app/rates.js': { moduleLines: [[1, 2]], functions: [[4, 6]], runtime: 'server', loadedDuringTest: true } },
    tests: [...MAP.tests.map((x) => (x.id === 'tax' ? { ...x, files: { ...x.files, 'app/rates.js': [[1, 2], [4, 6]] as LineRanges } } : x))],
  };
  assert.equal(ids([mod('app/rates.js', [1])], map), 'all');
  assert.deepEqual(ids([mod('app/rates.js', [5])], map), ['tax'], 'inside a function: still per test');
  const eager = { ...map, structure: { ...map.structure, 'app/rates.js': { moduleLines: [[1, 2]] as LineRanges, functions: [[4, 6]] as LineRanges, runtime: 'server' as const } } };
  assert.deepEqual(ids([mod('app/rates.js', [1])], eager), ['tax'], 'imported at startup: the loaders');
});

test('second review 1: CSS new text that adds a rule or a selector selects every loader', () => {
  const all = ['discount', 'search', 'tax'];
  // a declaration turned into "decl; } .card { display: none;"
  assert.deepEqual(ids([ch('app/style.css', { baseLines: [12], baseText: { 12: '  color: red;' }, addedText: ['  color: red; } .card { display: none;'], restructured: true })]), all);
  // a new selector inserted inside a used rule's span
  assert.deepEqual(ids([ch('app/style.css', { insertions: [2], addedText: ['.card,'] })]), all);
  // a new declaration: still only the rule's users
  assert.deepEqual(ids([ch('app/style.css', { insertions: [2], addedText: ['  margin: 0;'] })]), ['discount', 'tax']);
});

test('second review 2: a JS edit that adds or removes braces is judged as module-level', () => {
  // line 11 is inside quote(); the edit closes the function and adds top-level code
  assert.deepEqual(ids([ch('app/pricing.js', { baseLines: [11], addedText: ['  x(); }', 'globalThis.broken = 1;', 'function rest() {'], restructured: true })]), ['discount', 'tax']);
  assert.deepEqual(ids([ch('app/pricing.js', { insertions: [15], addedText: ['  }', 'boom();', '{'], restructured: false })]), ['tax'], 'balanced insertion inside a function: per test');
});

test('review: a changed file that no longer parses runs everything', () => {
  assert.equal(ids([ch('app/pricing.js', { baseLines: [11], unparseable: true })]), 'all');
});
