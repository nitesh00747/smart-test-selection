import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fileForUrl, loadConfig } from '../src/config.ts';
import { detectTestDir, parseServe } from '../src/init.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tia = (cwd: string, args: string[]) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [path.join(ROOT, 'dist/cli.js'), ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }) };
  } catch (e) {
    const err = e as { status: number; stdout: string };
    return { code: err.status, out: err.stdout };
  }
};

test('finding 5 (adoption): URL prefixes map to project folders, longest prefix first', () => {
  const serve = [{ url: '/', dir: 'web/' }, { url: '/assets/', dir: 'web/dist/assets/' }];
  assert.equal(fileForUrl(serve, '/assets/app-1a2b.js'), 'web/dist/assets/app-1a2b.js');
  assert.equal(fileForUrl(serve, '/'), 'web/index.html');
  assert.equal(fileForUrl(serve, '/docs/'), 'web/docs/index.html');
  assert.equal(fileForUrl(serve, '/a%20b.css'), 'web/a b.css');
  assert.equal(fileForUrl([{ url: '/static/', dir: 'public' }], '/other.js'), undefined);
  assert.equal(fileForUrl(serve, '/bad%E0.js'), 'web/bad%E0.js', 'a malformed escape does not throw');
});

test('config validation names the broken field', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-cfg-'));
  const write = (o: unknown) => writeFileSync(path.join(dir, '.tia.json'), JSON.stringify(o));
  write({ serve: [{ url: '/' }] });
  assert.throws(() => loadConfig(path.join(dir, '.tia.json')), /"serve"/);
  write({ collectors: [{ name: 'java', snapshot: 'x {out}', format: 'xml' }] });
  assert.throws(() => loadConfig(path.join(dir, '.tia.json')), /collector/);
  write({ servers: 'http://x' });
  assert.throws(() => loadConfig(path.join(dir, '.tia.json')), /"servers"/);
});

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-proj-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  mkdirSync(path.join(dir, 'specs'));
  mkdirSync(path.join(dir, 'public'));
  writeFileSync(path.join(dir, 'playwright.config.ts'), "export default { testDir: './specs' };\n");
  writeFileSync(path.join(dir, 'specs/a.spec.ts'), "import { test } from '@playwright/test';\n");
  return dir;
}

test('finding 6: tia init detects the test folder and writes config, .gitignore and workflow', () => {
  const dir = project();
  assert.equal(detectTestDir(dir), 'specs');
  assert.deepEqual(parseServe('/assets/=dist/assets/, /=public/'), [{ url: '/assets/', dir: 'dist/assets/' }, { url: '/', dir: 'public/' }]);
  assert.throws(() => parseServe('assets=dist'), /should look like/);
  const r = tia(dir, ['init', '--yes', '--serve', '/=public/', '--node-server', '--workflow']);
  assert.equal(r.code, 0);
  const config = JSON.parse(readFileSync(path.join(dir, '.tia.json'), 'utf8'));
  assert.deepEqual([config.testDir, config.serve, config.servers, config.recordArgs], ['specs', [{ url: '/', dir: 'public/' }], ['http://127.0.0.1:9339'], ['--workers=1']]);
  assert.match(readFileSync(path.join(dir, '.gitignore'), 'utf8'), /^\.tia\/$/m);
  assert.match(readFileSync(path.join(dir, '.github/workflows/tia.yml'), 'utf8'), /uses: nitesh00747\/smart-test-selection@/);
  assert.match(tia(dir, ['init', '--yes']).out, /already exists/, 'never overwrites without --force');
});

test('finding 7: tia doctor fails until the fixture is used, then passes', () => {
  const dir = project();
  tia(dir, ['init', '--yes', '--serve', '/=public/']);
  let r = tia(dir, ['doctor']);
  assert.equal(r.code, 1);
  assert.match(r.out, /❌ no test imports the recording fixture\n\s+-> In your specs or fixtures file: import \{ test, expect \} from 'smart-test-selection\/playwright'/);
  writeFileSync(path.join(dir, 'specs/a.spec.ts'), "import { test } from 'smart-test-selection/playwright';\n");
  r = tia(dir, ['doctor']);
  assert.match(r.out, /✅ tests use the recording fixture/);
  assert.match(r.out, /no coverage map yet/);
});

test('select and run with no map yet: run everything, and say why', () => {
  const dir = project();
  const r = tia(dir, ['select', '--format', 'explain']);
  assert.equal(r.code, 0);
  assert.match(r.out, /Run ALL tests, because:\n\s+- there is no coverage map yet/);
  assert.equal(tia(dir, ['select']).out.trim(), 'ALL');
});

test('finding 4: the --import hook gives coverage of an unchanged Node app, only while recording', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-hook-'));
  writeFileSync(path.join(dir, 'app.mjs'), "export function hello() { return 'hi'; }\nhello();\nsetInterval(() => {}, 1000);\n");
  const start = (env: Record<string, string>) =>
    new Promise<{ url?: string; stop: () => void }>((resolve) => {
      // --import takes a URL: a Windows path like C:\\... must become file:///C:/...
      const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(ROOT, 'dist/node.js')).href, 'app.mjs'], { cwd: dir, env: { ...process.env, ...env } });
      let err = '';
      child.stderr.on('data', (d) => {
        err += d;
        const url = /coverage control at (\S+)/.exec(err)?.[1];
        if (url) resolve({ url, stop: () => child.kill() });
      });
      setTimeout(() => resolve({ stop: () => child.kill() }), 5000);
    });

  const off = await start({ TIA_RECORD: '0' });
  off.stop();
  assert.equal(off.url, undefined, 'not recording: no endpoint, no overhead');

  const on = await start({ TIA_RECORD: '1', TIA_CONTROL_PORT: '0' });
  try {
    const scripts = (await (await fetch(`${on.url}/coverage`, { method: 'POST' })).json()) as { url: string }[];
    assert.ok(scripts.some((s) => s.url.endsWith('/app.mjs')), 'the app file is in the coverage');
    assert.ok(!scripts.some((s) => s.url.includes('node_modules') || s.url.startsWith('node:')), 'no dependencies or internals');
  } finally {
    on.stop();
  }
});
