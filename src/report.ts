/** Reading Playwright's JSON report. */

type Spec = { file: string; line: number; tests: { results: { status: string }[] }[] };
type Suite = { specs?: Spec[]; suites?: Suite[] };

/** "file:line" of every failing test in a Playwright JSON report. */
export function failingTests(report: { suites: Suite[] }, testDir = 'e2e'): string[] {
  const failed: string[] = [];
  const walk = (s: Suite) => {
    for (const spec of s.specs ?? []) {
      if (spec.tests.some((t) => t.results.some((r) => r.status !== 'passed' && r.status !== 'skipped'))) failed.push(`${testDir}/${spec.file}:${spec.line}`);
    }
    (s.suites ?? []).forEach(walk);
  };
  report.suites.forEach(walk);
  return failed;
}
