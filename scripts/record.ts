/**
 * npm run record [-- <playwright args>]
 *
 * Runs the whole suite with coverage on and builds .tia/map.json for the current commit.
 * Works the same on Windows (no `VAR=1 command` shell syntax). Extra arguments go to Playwright,
 * e.g. `npm run record -- --repeat-each=2` records twice and merges, so paths that depend on timing
 * are more likely to be seen.
 */
import { assertCleanTree, buildMap } from '../src/map.ts';
import { npx } from '../src/proc.ts';

try {
  assertCleanTree();
} catch (e) {
  console.error(`record: ${(e as Error).message}`);
  process.exit(2);
}
const r = npx(['playwright', 'test', '--reporter=list,json', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, TIA_RECORD: '1', PLAYWRIGHT_JSON_OUTPUT_NAME: 'test-results/results.json' },
});
if (r.status !== 0) {
  console.error('record: the suite failed, so no map was built (a map of a failing run would be incomplete)');
  process.exit(r.status ?? 1);
}
const map = buildMap();
const files = new Set(map.tests.flatMap((t) => Object.keys(t.files)));
console.log(`Coverage map: ${map.tests.length} tests, ${files.size} files, ${map.recordings} recording(s), commit ${map.commit.slice(0, 12)} -> .tia/map.json`);
