import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Session } from 'node:inspector/promises';
import { cssUsedLines, executedLines, insertionInsideFunction, intersects, mergeRanges, mergeStructure, structureOf, toRanges } from '../src/coverage.ts';

test('toRanges / mergeRanges / intersects', () => {
  assert.deepEqual(toRanges([3, 1, 2, 7, 8, 8]), [[1, 3], [7, 8]]);
  assert.deepEqual(mergeRanges([[1, 2]], [[3, 4], [9, 9]]), [[1, 4], [9, 9]]);
  assert.deepEqual(intersects([[1, 3], [7, 8]], [2, 5, 8]), [2, 8]);
});

test('nested ranges: an unused branch inside a used function is not executed', () => {
  const src = ['function f(x) {', '  if (x) {', '    return 1;', '  }', '  return 2;', '}', ''].join('\n');
  const fnEnd = src.indexOf('}\n', src.indexOf('return 2')) + 1;
  const branchStart = src.indexOf('{', src.indexOf('if (x)'));
  const branchEnd = src.indexOf('}', branchStart) + 1;
  const lines = executedLines(src, [
    { functionName: 'f', ranges: [{ startOffset: 0, endOffset: fnEnd, count: 1 }, { startOffset: branchStart, endOffset: branchEnd, count: 0 }] },
  ]);
  assert.deepEqual(lines, [[1, 2], [5, 6]]);
});

test('merging structures keeps only lines every recording saw as module-level', () => {
  const a = { moduleLines: [[1, 10]] as [number, number][], functions: [[2, 4]] as [number, number][] };
  const b = { moduleLines: [[1, 1], [5, 10]] as [number, number][], functions: [[2, 4], [5, 9]] as [number, number][] };
  assert.deepEqual(mergeStructure(a, b), { moduleLines: [[1, 1], [5, 10]], functions: [[2, 4], [5, 9]] });
});

test('insertions inside vs outside functions', () => {
  const s = { moduleLines: [], functions: [[3, 8]] as [number, number][] };
  assert.equal(insertionInsideFunction(s, 5), true);
  assert.equal(insertionInsideFunction(s, 3), true, 'right after the header');
  assert.equal(insertionInsideFunction(s, 8), false, 'after the closing brace');
  assert.equal(insertionInsideFunction(undefined, 5), false, 'unknown structure counts as module level');
});

test('CSS used ranges -> lines', () => {
  const css = 'a {\n  color: red;\n}\nb {\n  color: blue;\n}\n';
  assert.deepEqual(cssUsedLines(css, [{ start: css.indexOf('b {'), end: css.length - 1 }]), [[4, 6]]);
});

test('real V8 coverage: executed lines per call window, and the module-level structure', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-'));
  const file = path.join(dir, 'm.mjs');
  const src = [
    'export const RATE = 2;',
    'export function used(x) {',
    '  return x * RATE;',
    '}',
    'export function unused(x) {',
    '  return x + 1;',
    '}',
    'globalThis.loaded = true;',
    '',
  ].join('\n');
  writeFileSync(file, src);
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  const mod = await import(pathToFileURL(file).href);
  const pick = (result: { url: string; functions: never[] }[]) => result.find((s) => s.url === pathToFileURL(file).href)!.functions;

  const startup = pick((await session.post('Profiler.takePreciseCoverage')).result as never);
  const { topLevelRan } = await import('../src/coverage.ts');
  mod.used(3);
  const afterCall = pick((await session.post('Profiler.takePreciseCoverage')).result as never);
  session.disconnect();

  assert.ok(intersects(executedLines(src, startup), [1, 8]).length === 2, 'module level ran at import');
  assert.equal(topLevelRan(src, startup), true, 'loaded in the first window');
  assert.deepEqual(intersects(executedLines(src, afterCall), [1, 2, 3, 4, 5, 6, 7, 8]), [2, 3, 4], 'only the called function, counts reset since the last take');
  assert.equal(topLevelRan(src, afterCall), false, 'already loaded: the top level did not run again');
  const s = structureOf(src, afterCall);
  assert.deepEqual(intersects(s.moduleLines, [1, 2, 3, 4, 8]), [1, 2, 8], 'constants, `export` keywords and top-level statements; not function bodies');
  assert.ok(s.functions.some(([a, b]) => a === 2 && b === 4));
});
