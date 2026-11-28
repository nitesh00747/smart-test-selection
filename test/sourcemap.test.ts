import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Session } from 'node:inspector/promises';
import { build } from 'esbuild';
import { intersects } from '../src/coverage.ts';
import { decodeMappings, mapBundleCoverage, sourceMappingURL } from '../src/sourcemap.ts';

test('decodeMappings: base64 VLQ', () => {
  // "AAAA" = [0,0,0,0]; ";" = next line; "AACA" = line +1; "gB" = 16, "iB" = 17
  assert.deepEqual(decodeMappings('AAAA;AACA'), [
    { genLine: 0, genCol: 0, source: 0, line: 0, col: 0 },
    { genLine: 1, genCol: 0, source: 0, line: 1, col: 0 },
  ]);
  assert.deepEqual(decodeMappings('gBAAiB').map((s) => [s.genCol, s.col]), [[16, 17]]);
});

test('finding 9: coverage of a minified bundle is read back as coverage of each source file', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-bundle-'));
  writeFileSync(
    path.join(dir, 'lib.js'),
    ['export const TAX = 0.08;', 'export function tax(x) {', '  return x * TAX;', '}', 'export function unused(x) {', '  return `<p>', '    ${x}', '  </p>`;', '}', ''].join('\n'),
  );
  writeFileSync(path.join(dir, 'main.js'), ["import { tax } from './lib.js';", 'export function run() {', '  return tax(100);', '}', ''].join('\n'));
  await build({ entryPoints: [path.join(dir, 'main.js')], outfile: path.join(dir, 'out.mjs'), bundle: true, format: 'esm', minify: true, sourcemap: true, logLevel: 'silent' });

  const out = path.join(dir, 'out.mjs');
  const bundle = readFileSync(out, 'utf8');
  assert.equal(sourceMappingURL(bundle), 'out.mjs.map');
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  const mod = await import(pathToFileURL(out).href);
  await session.post('Profiler.takePreciseCoverage'); // drop the load
  mod.run();
  const { result } = (await session.post("Profiler.takePreciseCoverage")) as unknown as { result: { url: string; functions: never[] }[] };
  session.disconnect();

  const fns = result.find((s) => s.url === pathToFileURL(out).href)!.functions;
  const map = JSON.parse(readFileSync(out + '.map', 'utf8'));
  const files = mapBundleCoverage(bundle, fns, map, 'out.mjs.map');
  assert.deepEqual(Object.keys(files).sort(), ['lib.js', 'main.js']);
  assert.deepEqual(intersects(files['lib.js'].lines, [1, 2, 3, 5, 6, 7, 8]), [2, 3], 'tax() ran, unused() did not');
  assert.deepEqual(intersects(files['main.js'].lines, [2, 3]), [2, 3]);
  assert.ok(intersects(files['lib.js'].structure.moduleLines, [1]).length, 'the constant is module-level');
  assert.ok(!intersects(files['lib.js'].structure.moduleLines, [3]).length, 'a function body is not');
});
