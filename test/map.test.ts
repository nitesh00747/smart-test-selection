import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildMap, FRAGMENTS_DIR, MAP_FILE, readMap, writeJson, type Fragment } from '../src/map.ts';

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-map-'));
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 't');
  writeFileSync(path.join(dir, '.gitignore'), '.tia/\n');
  writeFileSync(path.join(dir, 'app.js'), 'x\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  return { dir, git };
}

const fragment = (lines: [number, number][], moduleLines: [number, number][]): Fragment => ({
  version: 2,
  id: 'e2e/a.spec.ts > t',
  title: 't',
  file: 'e2e/a.spec.ts',
  line: 3,
  files: { 'app.js': lines },
  assets: [],
  structure: { 'app.js': { moduleLines, functions: [] } },
});

test('finding 5: a map is never built from uncommitted code', () => {
  const { dir } = project();
  writeJson(path.join(dir, FRAGMENTS_DIR, 'a.0.json'), fragment([[1, 1]], [[1, 1]]));
  writeFileSync(path.join(dir, 'app.js'), 'changed\n');
  assert.throws(() => buildMap(dir), /Uncommitted changes: app\.js/);
  rmSync(dir, { recursive: true, force: true });
});

test('finding 14: repeated recordings are merged (union of lines, intersection of module-level lines)', () => {
  const { dir, git } = project();
  writeJson(path.join(dir, FRAGMENTS_DIR, 'a.0.json'), fragment([[1, 2]], [[1, 5]]));
  writeJson(path.join(dir, FRAGMENTS_DIR, 'a.1.json'), fragment([[4, 4]], [[1, 1]]));
  const map = buildMap(dir);
  assert.equal(map.recordings, 2);
  assert.equal(map.tests.length, 1);
  assert.deepEqual(map.tests[0].files['app.js'], [[1, 2], [4, 4]]);
  assert.deepEqual(map.structure['app.js'].moduleLines, [[1, 1]]);
  assert.equal(map.commit, git('rev-parse', 'HEAD').trim());
  assert.deepEqual(readMap(dir).tests, map.tests);
  rmSync(dir, { recursive: true, force: true });
});

test('finding 24: clear errors for no recording and for an old map', () => {
  const { dir } = project();
  assert.throws(() => buildMap(dir), /Nothing was recorded. Do your tests import/);
  assert.throws(() => readMap(dir), /No coverage map/);
  writeJson(path.join(dir, MAP_FILE), { version: 1, tests: [] });
  assert.throws(() => readMap(dir), /version 1; this tool reads version 2/);
  rmSync(dir, { recursive: true, force: true });
});

test('review: fragments from another version of the fixture are refused, with what to do', () => {
  const { dir } = project();
  writeJson(path.join(dir, FRAGMENTS_DIR, 'a.0.json'), { ...fragment([[1, 1]], [[1, 1]]), version: 1 });
  assert.throws(() => buildMap(dir), /use the same smart-test-selection version for both/);
  rmSync(dir, { recursive: true, force: true });
});
