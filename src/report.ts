/** Reading Playwright's JSON report. */

/**
 * One test in one project. `status` is Playwright's verdict over all its attempts: "expected",
 * "unexpected", "flaky" (failed, then passed on a retry) or "skipped". `results` has one entry per
 * attempt.
 */
type Test = { status?: string; results: { status: string }[] };
type Spec = { file: string; line: number; tests: Test[] };
type Suite = { specs?: Spec[]; suites?: Suite[] };

type Outcome = 'failed' | 'flaky' | 'ok';

function outcome(t: Test): Outcome {
  // Playwright's own verdict, when the report has it: it accounts for retries and test.fail()
  if (t.status) return t.status === 'unexpected' ? 'failed' : t.status === 'flaky' ? 'flaky' : 'ok';
  // Otherwise from the attempts: the last one decides, and an earlier failure makes it flaky
  const bad = (r: { status: string }) => r.status !== 'passed' && r.status !== 'skipped';
  if (!t.results.some(bad)) return 'ok';
  return bad(t.results[t.results.length - 1]) ? 'failed' : 'flaky';
}

function specsWhere(report: { suites: Suite[] }, testDir: string, keep: (outcomes: Outcome[]) => boolean): string[] {
  const keys: string[] = [];
  const walk = (s: Suite) => {
    for (const spec of s.specs ?? []) {
      if (keep(spec.tests.map(outcome))) keys.push(`${testDir}/${spec.file}:${spec.line}`);
    }
    (s.suites ?? []).forEach(walk);
  };
  report.suites.forEach(walk);
  return keys;
}

/**
 * "file:line" of every failing test in a Playwright JSON report. A test that failed and then passed
 * on a retry is flaky, not failing: Playwright passes the run, so it doesn't count here either.
 */
export function failingTests(report: { suites: Suite[] }, testDir = 'e2e'): string[] {
  return specsWhere(report, testDir, (o) => o.includes('failed'));
}

/** "file:line" of every test that failed at first and passed on a retry, and failed in no project. */
export function flakyTests(report: { suites: Suite[] }, testDir = 'e2e'): string[] {
  return specsWhere(report, testDir, (o) => o.includes('flaky') && !o.includes('failed'));
}
