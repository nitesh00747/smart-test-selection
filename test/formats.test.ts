import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseCobertura, parseJacoco, parseLcov, readReport } from '../src/formats.ts';
import { collectorCoverage } from '../src/recorder.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { selectTests } from '../src/select.ts';
import type { CoverageMap } from '../src/map.ts';

const LCOV = ['TN:', 'SF:src/app.py', 'DA:1,1', 'DA:2,0', 'DA:3,4', 'end_of_record', 'SF:/abs/other.py', 'DA:9,1', 'end_of_record'].join('\n');
const COBERTURA = `<?xml version="1.0"?>
<coverage><sources><source>src</source></sources><packages><package name="Shop"><classes>
  <class name="Shop.Cart" filename="Shop/Cart.cs"><methods><method name="Add"><lines><line number="10" hits="3"/></lines></method></methods>
    <lines><line number="10" hits="3"/><line number="11" hits="0"/><line number="12" hits="1" branch="true"/></lines></class>
</classes></package></packages></coverage>`;
const JACOCO = `<?xml version="1.0"?><report name="r"><package name="com/shop"><class name="com/shop/Cart"/>
  <sourcefile name="Cart.java"><line nr="5" mi="0" ci="3" mb="0" cb="0"/><line nr="6" mi="2" ci="0"/><line nr="7" mi="0" ci="1"/></sourcefile>
</package></report>`;

test('LCOV, Cobertura and JaCoCo: executed lines per file', () => {
  assert.deepEqual(parseLcov(LCOV), { 'src/app.py': [1, 3], '/abs/other.py': [9] });
  assert.deepEqual(parseCobertura(COBERTURA), { lines: { 'Shop/Cart.cs': [10, 10, 12] }, sources: ['src'] });
  assert.deepEqual(parseJacoco(JACOCO), { 'com/shop/Cart.java': [5, 7] });
});

test('reports resolve to project files through source roots; files outside the project are dropped', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'tia-fmt-'));
  mkdirSync(path.join(root, 'src/Shop'), { recursive: true });
  mkdirSync(path.join(root, 'src/main/java/com/shop'), { recursive: true });
  writeFileSync(path.join(root, 'src/app.py'), '');
  writeFileSync(path.join(root, 'src/Shop/Cart.cs'), '');
  writeFileSync(path.join(root, 'src/main/java/com/shop/Cart.java'), '');
  assert.deepEqual(readReport('lcov', LCOV, root), { 'src/app.py': [[1, 1], [3, 3]] });
  assert.deepEqual(readReport('cobertura', COBERTURA, root), { 'src/Shop/Cart.cs': [[10, 10], [12, 12]] }, 'via <source>');
  assert.deepEqual(readReport('jacoco', JACOCO, root, ['src/main/java']), { 'src/main/java/com/shop/Cart.java': [[5, 5], [7, 7]] });
});

test('finding 9: a collector command is run and its report read', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'tia-col-'));
  mkdirSync(path.join(root, 'src'));
  writeFileSync(path.join(root, 'src/app.py'), 'x\n');
  writeFileSync(path.join(root, 'dump.mjs'), `import { writeFileSync } from 'node:fs'; writeFileSync(process.argv[2], ${JSON.stringify(LCOV)});`);
  const lines = collectorCoverage(root, { name: 'py', format: 'lcov', snapshot: `node dump.mjs {out}` });
  assert.deepEqual(lines, { 'src/app.py': [[1, 1], [3, 3]] });
  assert.throws(() => collectorCoverage(root, { name: 'broken', format: 'lcov', snapshot: 'node -e ""' }), /wrote no file/);
});

test('files from a collector (no function boundaries) select every test that ran them: file level', () => {
  const map: CoverageMap = {
    version: 2, commit: 'c', createdAt: '', recordings: 1, config: DEFAULT_CONFIG, structure: {},
    tests: [
      { id: 'a', title: 'a', file: 'e2e/a.spec.ts', line: 1, files: { 'src/Cart.java': [[5, 5]] }, assets: [] },
      { id: 'b', title: 'b', file: 'e2e/a.spec.ts', line: 9, files: { 'src/Cart.java': [[40, 41]] }, assets: [] },
      { id: 'c', title: 'c', file: 'e2e/a.spec.ts', line: 20, files: {}, assets: [] },
    ],
  };
  const sel = selectTests([{ file: 'src/Cart.java', status: 'modified', baseLines: [40], insertions: [], baseText: {}, cosmetic: 0, addedText: [], restructured: false }], map);
  assert.deepEqual(sel.tests.map((t) => t.test.id), ['a', 'b']);
});
