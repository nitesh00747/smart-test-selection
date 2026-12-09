import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.ts');
const tia = (args: string[]) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, ['--import', 'tsx', CLI, ...args], { encoding: 'utf8' }) };
  } catch (e) {
    const err = e as { status: number; stdout: string };
    return { code: err.status, out: err.stdout };
  }
};

const report = (failing: string[]) => ({
  suites: [
    {
      specs: ['a.spec.ts:3', 'a.spec.ts:9', 'b.spec.ts:4'].map((k) => ({
        file: k.split(':')[0],
        line: Number(k.split(':')[1]),
        tests: [{ results: [{ status: failing.includes(k) ? 'failed' : 'passed' }] }],
      })),
    },
  ],
});

test('finding 23: audit flags failing tests the selection skipped', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-audit-'));
  const sel = path.join(dir, 'sel.json');
  writeFileSync(sel, JSON.stringify({ mode: 'some', keys: ['e2e/a.spec.ts:3'] }));
  const res = path.join(dir, 'res.json');

  writeFileSync(res, JSON.stringify(report(['a.spec.ts:3'])));
  assert.deepEqual([tia(['audit', sel, res]).code, /all 1 failing/.test(tia(['audit', sel, res]).out)], [0, true]);

  writeFileSync(res, JSON.stringify(report(['a.spec.ts:3', 'b.spec.ts:4'])));
  const r = tia(['audit', sel, res]);
  assert.equal(r.code, 1);
  assert.match(r.out, /MISSED BY SELECTION: 1 of 2/);
  assert.match(r.out, /e2e\/b\.spec\.ts:4/);
  assert.match(r.out, /still caught/);
});

test('audit: a skipped test that failed and then passed on a retry is reported as flaky, not missed', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-audit-'));
  const sel = path.join(dir, 'sel.json');
  writeFileSync(sel, JSON.stringify({ mode: 'some', keys: ['e2e/a.spec.ts:3'] }));
  const res = path.join(dir, 'res.json');
  const withFlaky = {
    suites: [
      {
        specs: [
          { file: 'a.spec.ts', line: 3, tests: [{ status: 'expected', results: [{ status: 'passed' }] }] },
          { file: 'b.spec.ts', line: 4, tests: [{ status: 'flaky', results: [{ status: 'failed' }, { status: 'passed' }] }] },
        ],
      },
    ],
  };
  writeFileSync(res, JSON.stringify(withFlaky));
  const r = tia(['audit', sel, res]);
  assert.equal(r.code, 0);
  assert.match(r.out, /Flaky, not counted: 1 test/);
  assert.match(r.out, /e2e\/b\.spec\.ts:4/);
  assert.match(r.out, /the full run passed/);
  assert.doesNotMatch(r.out, /MISSED BY SELECTION/);
});

test('finding 6: there is no --since; the map commit is the only base', () => {
  assert.doesNotMatch(tia([]).out, /--since/);
  const r = execFileSyncSafe(['select', '--since', 'HEAD~1']);
  assert.equal(r.code, 2);
  assert.match(r.err, /--since was removed/);
});

function execFileSyncSafe(args: string[]) {
  try {
    execFileSync(process.execPath, ['--import', 'tsx', CLI, ...args], { encoding: 'utf8', stdio: 'pipe' });
    return { code: 0, err: '' };
  } catch (e) {
    const err = e as { status: number; stderr: string };
    return { code: err.status, err: err.stderr };
  }
}
