import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failingTests, flakyTests } from '../src/report.ts';

type T = { status?: string; results: { status: string }[] };
const spec = (key: string, ...tests: T[]) => ({ file: key.split(':')[0], line: Number(key.split(':')[1]), tests });
const attempts = (...statuses: string[]) => statuses.map((status) => ({ status }));

test('Playwright verdicts: unexpected fails, flaky is flaky, expected and skipped pass', () => {
  const report = {
    suites: [
      {
        specs: [
          spec('a.spec.ts:3', { status: 'unexpected', results: attempts('failed', 'failed') }),
          spec('a.spec.ts:9', { status: 'flaky', results: attempts('failed', 'passed') }),
          spec('b.spec.ts:4', { status: 'expected', results: attempts('passed') }),
          spec('b.spec.ts:8', { status: 'skipped', results: attempts('skipped') }),
          // test.fail(): the test is expected to fail, and it did
          spec('c.spec.ts:2', { status: 'expected', results: attempts('failed') }),
        ],
        suites: [{ specs: [spec('d.spec.ts:5', { status: 'flaky', results: attempts('timedOut', 'passed') })] }],
      },
    ],
  };
  assert.deepEqual(failingTests(report), ['e2e/a.spec.ts:3']);
  assert.deepEqual(flakyTests(report), ['e2e/a.spec.ts:9', 'e2e/d.spec.ts:5']);
});

test('without a verdict, the last attempt decides and an earlier failure makes it flaky', () => {
  const report = {
    suites: [
      {
        specs: [
          spec('a.spec.ts:3', { results: attempts('failed') }),
          spec('a.spec.ts:9', { results: attempts('failed', 'passed') }),
          spec('b.spec.ts:4', { results: attempts('passed') }),
        ],
      },
    ],
  };
  assert.deepEqual(failingTests(report, 'tests'), ['tests/a.spec.ts:3']);
  assert.deepEqual(flakyTests(report, 'tests'), ['tests/a.spec.ts:9']);
});

test('one spec in several projects: failing in any project wins over flaky in another', () => {
  const report = {
    suites: [
      {
        specs: [
          spec('a.spec.ts:3', { status: 'flaky', results: attempts('failed', 'passed') }, { status: 'unexpected', results: attempts('failed') }),
          spec('a.spec.ts:9', { status: 'flaky', results: attempts('failed', 'passed') }, { status: 'expected', results: attempts('passed') }),
        ],
      },
    ],
  };
  assert.deepEqual(failingTests(report), ['e2e/a.spec.ts:3']);
  assert.deepEqual(flakyTests(report), ['e2e/a.spec.ts:9']);
});
