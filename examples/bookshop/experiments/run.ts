/**
 * Is selection safe, and what does it save? Measured, not claimed.
 *
 *   npm run experiment              hand-written bugs + structural changes + 60 generated mutants
 *   MUTANTS=200 npm run experiment  more mutants
 *   npm run experiment -- <text>    only the changes whose name contains <text> (no report written)
 *   DRY_RUN=1 npm run experiment    only compute the selections (no test runs); compare with the last results
 *   MERGE=1 npm run experiment      run only changes missing from the last results, then rewrite the
 *                                   report with all of them (valid while the app and tests are unchanged:
 *                                   check with DRY_RUN=1 that the old selections still hold)
 *   BUNDLE=1 npm run record && BUNDLE=1 npm run experiment
 *                                   the same with the front end served as a minified bundle + source map
 *
 * Every change is applied in a throwaway git worktree (your files are never touched, even on Ctrl+C):
 *   1. ask `select` which tests to run (with the tool and config of the recorded commit, like CI)
 *   2. run the FULL suite: which tests really fail?
 *   3. run the SELECTED tests on their own, timed
 *   4. "escaped": the full suite fails but the selected run passes (the bug would get through)
 *      "missed":  a failing test that selection left out (even if other selected tests caught the bug)
 *
 * Needs a clean working tree and a map recorded at HEAD (npm run record).
 * Writes experiments/results.json and docs/EXPERIMENT.md.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { changesSince, failingTests, MAP_FILE, npx, playwrightArgs, readMap, selectedKeys, selectTests } from 'smart-test-selection';

type Kind = 'bug' | 'harmless' | 'structural' | 'mutant';
type Change = { name: string; kind: Kind; apply: (dir: string) => void };

const edit = (file: string, find: string, replace: string) => (dir: string) => {
  const p = path.join(dir, file);
  const s = readFileSync(p, 'utf8');
  const at = s.indexOf(find);
  if (at < 0 || s.indexOf(find, at + 1) >= 0) throw new Error(`the text to replace must occur exactly once in ${file}: ${find}`);
  writeFileSync(p, s.slice(0, at) + replace + s.slice(at + find.length));
};
const both = (...fs: ((dir: string) => void)[]) => (dir: string) => fs.forEach((f) => f(dir));
const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });

const HAND: Change[] = [
  ['Tax rate 8% -> 9%', 'app/server/pricing.js', 'TAX_RATE = 0.08', 'TAX_RATE = 0.09'],
  ['Free shipping from $60', 'app/server/pricing.js', 'FREE_SHIPPING_FROM = 5000', 'FREE_SHIPPING_FROM = 6000'],
  ['SAVE10 gives 15%', 'app/server/pricing.js', 'subtotal * 0.1)', 'subtotal * 0.15)'],
  ['BOOKWORM needs $40', 'app/server/pricing.js', 'subtotal >= 3000', 'subtotal >= 4000'],
  ['Discount codes become case-sensitive', 'app/server/pricing.js', 'DISCOUNTS[code.toUpperCase()]', 'DISCOUNTS[code]'],
  ['Unknown-code message reworded', 'app/server/pricing.js', '`Unknown discount code ${code}.`', '`Code ${code} is not valid.`'],
  ['Search ignores authors', 'app/server/catalog.js', ' || b.author.toLowerCase().includes(needle)', ''],
  ['Genres not sorted', 'app/server/catalog.js', '.map((b) => b.genre))].sort()', '.map((b) => b.genre))]'],
  ['Quantity 0 no longer removes a line', 'app/server/cart.js', 'if (qty <= 0) cart.delete(bookId);', 'if (qty < 0) cart.delete(bookId);'],
  ['Average rating counts reviews instead', 'app/server/reviews.js', 'list.reduce((s, r) => s + r.rating, 0) / list.length', 'list.length'],
  ['Review length message reworded', 'app/server/reviews.js', "'Please write at least 10 characters.'", "'Too short.'"],
  ['Order no longer empties the cart', 'app/server/orders.js', '  clear(username);\n', ''],
  ['Login error reworded', 'app/server/auth.js', "'Wrong username or password.'", "'Login failed.'"],
  ['Money shows one decimal', 'app/public/js/format.js', '.toFixed(2)', '.toFixed(1)'],
  ['Empty search message reworded', 'app/public/js/catalog.js', "'No books match your search.'", "'Nothing found.'"],
  ['Free shipping label in capitals', 'app/public/js/checkout.js', "'Free'", "'FREE'"],
  ['Cart line price ignores quantity', 'app/public/js/cart.js', 'price(l.book.price * l.qty)', 'price(l.book.price)'],
  ['Errors are no longer hidden by default', 'app/public/css/style.css', '.hidden {\n  display: none;', '.hidden {\n  display: block;'],
].map(([name, file, find, replace]) => ({ name, kind: 'bug' as Kind, apply: edit(file, find, replace) }));

const HARMLESS: Change[] = [
  { name: 'Rename a variable in reviews', kind: 'harmless', apply: edit('app/server/reviews.js', 'const list = reviews.get(bookId) ?? [];\n  list.push({ by, rating, text: text.trim() });\n  reviews.set(bookId, list);', 'const entries = reviews.get(bookId) ?? [];\n  entries.push({ by, rating, text: text.trim() });\n  reviews.set(bookId, entries);') },
  { name: 'Reword the order-not-found error (one-line ternary)', kind: 'harmless', apply: edit('app/server/http.js', "'No such order.'", "'Order not found.'") },
  { name: 'Change a comment in cart.js', kind: 'harmless', apply: edit('app/server/cart.js', '// username -> Map(bookId -> qty)', '// one cart per user: bookId -> quantity') },
  { name: 'Tweak the page background colour', kind: 'harmless', apply: edit('app/public/css/style.css', 'background: #faf8f4;', 'background: #f7f4ee;') },
  { name: 'Edit the README', kind: 'harmless', apply: edit('README.md', '# Smart test selection', '# Smart test selection (edited)') },
];

// The changes that broke selection in the first review, kept as permanent checks
const STRUCTURAL: Change[] = [
  { name: 'Top-level code appended after the last function (cart.js)', kind: 'structural', apply: (d) => writeFileSync(path.join(d, 'app/server/cart.js'), readFileSync(path.join(d, 'app/server/cart.js'), 'utf8') + 'carts.get = () => new Map();\n') },
  { name: 'Top-level code inserted between two functions (reviews.js)', kind: 'structural', apply: edit('app/server/reviews.js', '  return { ok: true };\n}\n', '  return { ok: true };\n}\nreviews.get = () => undefined;\n') },
  { name: 'Code file moved into docs/ (staged rename)', kind: 'structural', apply: (d) => { mkdirSync(path.join(d, 'docs/old'), { recursive: true }); git(d, 'mv', 'app/server/reviews.js', 'docs/old/reviews.js'); } },
  { name: '.tia.json ignores everything, plus a tax bug', kind: 'structural', apply: both(edit('.tia.json', '"ignore": [', '"ignore": ["**", '), edit('app/server/pricing.js', 'TAX_RATE = 0.08', 'TAX_RATE = 0.09')) },
  { name: 'A dependency changed (package.json), plus a tax bug', kind: 'structural', apply: both(edit('package.json', '"private": true,', '"private": true,\n  "version": "1.0.1",'), edit('app/server/pricing.js', 'TAX_RATE = 0.08', 'TAX_RATE = 0.09')) },
  { name: 'A CSS selector changed to hide every card', kind: 'structural', apply: edit('app/public/css/style.css', '.hidden {', '.hidden,\n.card {') },
  { name: 'A CSS selector inserted before a used rule (hides every card)', kind: 'structural', apply: edit('app/public/css/style.css', '.hidden {', '.card,\n.hidden {') },
  { name: 'A CSS declaration turned into a new rule', kind: 'structural', apply: edit('app/public/css/style.css', '.hidden {\n  display: none;', '.hidden {\n  display: none; } .card { display: none;') },
  { name: 'A function split, with top-level code in between (cart.js)', kind: 'structural', apply: edit('app/server/cart.js', '  carts.delete(username);\n', '  carts.delete(username);\n}\ncarts.get = () => new Map();\nfunction clearAgain(username) {\n') },
  { name: 'A browser module gets a top-level statement', kind: 'structural', apply: (d) => writeFileSync(path.join(d, 'app/public/js/format.js'), readFileSync(path.join(d, 'app/public/js/format.js'), 'utf8') + "document.title = 'x'; document.body.dataset.broken = ''; document.querySelector('nav')?.remove();\n") },
];

/** Small mutation operators, applied to one line each. Deterministic for a given seed. */
const OPERATORS: [string, RegExp, string][] = [
  ['=== -> !==', /===/, '!=='],
  ['!== -> ===', /!==/, '==='],
  ['<= -> <', /<=/, '<'],
  ['>= -> >', />=/, '>'],
  ['&& -> ||', /&&/, '||'],
  ['|| -> &&', /\|\|/, '&&'],
  ['+ -> -', / \+ /, ' - '],
  ['* -> /', / \* /, ' / '],
  ['number + 1', /\b(\d+)\b(?![\w.])/, '$1+1'],
  ['true -> false', /\btrue\b/, 'false'],
  ['false -> true', /\bfalse\b/, 'true'],
  ["'text' -> 'text!'", /'([^'\\]{2,})'/, "'$1!'"],
  ['delete statement', /^(\s+)(?!return\b)[\w.[\]()]+.*;\s*$/, '$1;'],
];

function mutants(root: string, count: number, seed = 42): Change[] {
  const files = ['app/server', 'app/public/js'].flatMap((d) => readdirSync(path.join(root, d)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`));
  const all: Change[] = [];
  for (const file of files) {
    const lines = readFileSync(path.join(root, file), 'utf8').split('\n');
    lines.forEach((text, i) => {
      if (/^\s*(import|export \{|\/\/|\*)/.test(text) || !text.trim()) return;
      for (const [op, re, rep] of OPERATORS) {
        if (!re.test(text)) continue;
        const mutated = text.replace(re, rep);
        if (mutated === text) continue;
        all.push({
          name: `${file}:${i + 1} ${op}`,
          kind: 'mutant',
          apply: (d) => {
            const p = path.join(d, file);
            const now = readFileSync(p, 'utf8').split('\n');
            now[i] = mutated;
            writeFileSync(p, now.join('\n'));
          },
        });
      }
    });
  }
  let s = seed; // tiny LCG so the sample is the same every run
  const rand = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.slice(0, count);
}

function runSuite(dir: string, args: string[] = []) {
  const started = Date.now();
  const out = path.join(dir, 'test-results', 'exp.json');
  rmSync(out, { force: true });
  npx(['playwright', 'test', '--reporter=json', ...args], { cwd: dir, env: { ...process.env, CI: '1', TIA_RECORD: '0', TIA_FAIL_FAST: '1', PLAYWRIGHT_JSON_OUTPUT_NAME: out }, maxBuffer: 1 << 26 });
  const seconds = (Date.now() - started) / 1000;
  if (!existsSync(out)) return { failed: ['(the suite did not run)'], seconds, ran: 0 };
  const report = JSON.parse(readFileSync(out, 'utf8'));
  const ran = JSON.stringify(report).match(/"status":"(passed|failed|timedOut|interrupted)"/g)?.length ?? 0;
  const failed = failingTests(report);
  // A run that couldn't start (the app crashed) has errors but no failing specs
  if (!failed.length && report.errors?.length) failed.push('(the suite did not run)');
  return { failed, seconds, ran };
}

function main() {
  const root = process.cwd();
  const map = readMap(root);
  const head = git(root, 'rev-parse', 'HEAD').trim();
  if (map.commit !== head) throw new Error(`The map is for ${map.commit.slice(0, 12)}, HEAD is ${head.slice(0, 12)}. Run: npm run record`);
  if (!!map.bundle !== (process.env.BUNDLE === '1')) throw new Error(`The map was recorded ${map.bundle ? 'with' : 'without'} BUNDLE=1; run the experiment the same way.`);
  if (git(root, 'status', '--porcelain').trim()) throw new Error('Commit or stash your changes first: the experiment works on a copy of HEAD.');
  const only = process.argv[2];
  const bundleMode = process.env.BUNDLE === '1';
  const resultsFile = bundleMode ? 'experiments/results-bundle.json' : 'experiments/results.json';
  const previous: Row[] = process.env.MERGE === '1' && existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, 'utf8')).rows : [];
  const all = [...HAND, ...HARMLESS, ...STRUCTURAL, ...mutants(root, Number(process.env.MUTANTS ?? 60))].filter((c) => (!only || c.name.includes(only)) && !previous.some((r) => r.name === c.name));

  // Worktrees left by an experiment that was killed hard
  for (const line of git(root, 'worktree', 'list', '--porcelain').split('\n')) {
    const stale = /^worktree (.*tia-experiment-.*)$/.exec(line)?.[1];
    if (stale) git(root, 'worktree', 'remove', '--force', stale);
  }
  git(root, 'worktree', 'prune');

  // A throwaway worktree of HEAD: changes are planted there, never in your files.
  // This project may be a folder inside the repo (here examples/bookshop): work in that folder of it.
  const top = git(root, 'rev-parse', '--show-toplevel').trim();
  const prefix = git(root, 'rev-parse', '--show-prefix').trim();
  const tree = mkdtempSync(path.join(tmpdir(), 'tia-experiment-'));
  git(root, 'worktree', 'add', '--detach', '-q', tree, 'HEAD');
  const dir = path.join(tree, prefix);
  const cleanup = () => {
    try {
      git(root, 'worktree', 'remove', '--force', tree);
    } catch {
      // already gone
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      cleanup();
      process.exit(130);
    });
  }
  try {
    symlinkSync(path.join(top, 'node_modules'), path.join(tree, 'node_modules'), 'junction');
    cpSync(path.join(root, MAP_FILE), path.join(dir, MAP_FILE));
    const reset = () => {
      git(dir, 'reset', '--hard', '-q');
      git(dir, 'clean', '-fdq'); // keeps ignored files: node_modules link, .tia, test-results
    };

    if (process.env.DRY_RUN === '1') {
      const last = existsSync(resultsFile) ? (JSON.parse(readFileSync(resultsFile, 'utf8')).rows as Row[]) : [];
      let changed = 0;
      for (const c of all) {
        reset();
        c.apply(dir);
        const sel = selectTests(changesSince(map.commit, dir), map);
        const before = last.find((r) => r.name === c.name);
        const now = selectedKeys(sel, map).size;
        if (before && before.selected !== now) changed++;
        console.log(`${before && before.selected !== now ? 'CHANGED' : 'same   '} ${c.name.slice(0, 60).padEnd(60)} ${sel.mode === 'all' ? 'all' : now}${before ? ` (last run: ${before.selected})` : ''}`);
      }
      reset();
      console.log(`\n${changed} of ${all.length} selections differ from ${resultsFile}`);
      return;
    }

    const baseline = runSuite(dir);
    if (baseline.failed.length) throw new Error(`The suite must pass before the experiment; failing: ${baseline.failed.join(', ')}`);

    // Rows for changes that no longer exist (renamed probes, mutants whose lines moved) are dropped,
    // so the report only ever describes this code
    const current = new Set([...HAND, ...HARMLESS, ...STRUCTURAL, ...mutants(root, Number(process.env.MUTANTS ?? 60))].map((c) => c.name));
    const stale = previous.filter((r) => !current.has(r.name));
    if (stale.length) console.log(`Dropping ${stale.length} result(s) for changes that no longer exist`);
    const rows: Row[] = previous.filter((r) => current.has(r.name));
    for (const c of all) {
      reset();
      c.apply(dir);
      // the tool and config of the recorded commit decide, like the CI job does
      const sel = selectTests(changesSince(map.commit, dir), map);
      const keys = selectedKeys(sel, map);
      const full = runSuite(dir);
      const selectedRun = sel.mode === 'none' ? { failed: [], seconds: 0, ran: 0 } : sel.mode === 'all' ? full : runSuite(dir, playwrightArgs(sel));
      const missed = full.failed.filter((k) => !k.startsWith('(') && !keys.has(k));
      const escaped = full.failed.length > 0 && selectedRun.failed.length === 0;
      const row = { name: c.name, kind: c.kind, mode: sel.mode, selected: keys.size, total: map.tests.length, failing: full.failed.length, missed, escaped, fullSeconds: full.seconds, selectedSeconds: selectedRun.seconds };
      rows.push(row);
      const flag = escaped ? 'ESCAPED' : missed.length ? 'missed ' : 'ok     ';
      console.log(`${flag} ${c.name.slice(0, 60).padEnd(60)} ran ${sel.mode === 'all' ? 'all' : String(keys.size).padStart(3)}/${map.tests.length}  failing ${String(full.failed.length).padStart(2)}  ${selectedRun.seconds.toFixed(1)}s vs ${full.seconds.toFixed(1)}s${missed.length ? `  missed: ${missed.join(', ')}` : ''}`);
    }
    reset();
    if (only) return;
    const order = [...HAND, ...HARMLESS, ...STRUCTURAL].map((c) => c.name);
    rows.sort((a, b) => (order.includes(a.name) ? order.indexOf(a.name) : 1e6) - (order.includes(b.name) ? order.indexOf(b.name) : 1e6));
    report(rows, map.tests.length);
  } finally {
    cleanup();
  }
}

type Row = { name: string; kind: Kind; mode: string; selected: number; total: number; failing: number; missed: string[]; escaped: boolean; fullSeconds: number; selectedSeconds: number };

function report(rows: Row[], total: number) {
  const breaking = rows.filter((r) => r.failing > 0);
  const escaped = rows.filter((r) => r.escaped);
  const missedTests = rows.reduce((n, r) => n + r.missed.length, 0);
  const failingTests = rows.reduce((n, r) => n + r.failing, 0);
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const share = avg(rows.map((r) => r.selected / r.total));
  const wall = avg(rows.map((r) => r.selectedSeconds)) / avg(rows.map((r) => r.fullSeconds));
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const kinds = (k: Kind) => rows.filter((r) => r.kind === k);
  const summary = {
    date: new Date().toISOString().slice(0, 10),
    changes: rows.length,
    byKind: Object.fromEntries((['bug', 'harmless', 'structural', 'mutant'] as Kind[]).map((k) => [k, kinds(k).length])),
    breakingChanges: breaking.length,
    escaped: escaped.length,
    failingTests,
    missedTests,
    avgTestsRun: share,
    avgWallTimeShare: wall,
    avgFullSeconds: avg(rows.map((r) => r.fullSeconds)),
    avgSelectedSeconds: avg(rows.map((r) => r.selectedSeconds)),
  };
  const bundle = process.env.BUNDLE === '1';
  writeFileSync(bundle ? 'experiments/results-bundle.json' : 'experiments/results.json', JSON.stringify({ summary, bundle, rows }, null, 2) + '\n');

  const runs = (r: Row) => (r.mode === 'all' ? `all ${r.total}` : `${r.selected} of ${r.total}`);
  const table = (list: Row[]) => [
    '| Change | Tests run | Failing | Missed | Escaped | Time (selected / full) |',
    '|---|---|---|---|---|---|',
    ...list.map((r) => `| ${r.name} | ${runs(r)} | ${r.failing} | ${r.missed.length || '-'} | ${r.escaped ? '**yes**' : '-'} | ${r.selectedSeconds.toFixed(1)}s / ${r.fullSeconds.toFixed(1)}s |`),
  ];
  const mutantRows = kinds('mutant');
  const md = [
    bundle ? '# Experiment: how safe is selection, with a bundled front end?' : '# Experiment: how safe is selection?',
    '',
    ...(bundle ? ['The browser code is served as one minified esbuild bundle (`BUNDLE=1`), so all browser coverage comes back through the source map. Plain-modules results: [EXPERIMENT.md](EXPERIMENT.md).', ''] : []),
    `Generated by \`npm run experiment\` on ${summary.date}: ${rows.length} changes (${summary.byKind.bug} hand-written bugs, ${summary.byKind.harmless} harmless edits, ${summary.byKind.structural} structural changes, ${summary.byKind.mutant} generated mutants), one at a time, each in a throwaway copy of the repo. For each change the **full** suite ran, and then the **selected** tests ran on their own.`,
    '',
    '- **Escaped**: the full suite failed but the selected tests passed. The bug would have got through. This is the number that matters.',
    '- **Missed**: a failing test that selection left out, even if other selected tests still caught the bug.',
    '',
    '## Result',
    '',
    '| | |',
    '|---|---|',
    `| Changes that broke at least one test | ${breaking.length} of ${rows.length} |`,
    `| **Escaped** | **${escaped.length}** |`,
    `| Failing tests missed by selection | ${missedTests} of ${failingTests} |`,
    `| Tests run, on average | ${pct(share)} of the suite |`,
    `| Wall-clock time, on average | ${summary.avgSelectedSeconds.toFixed(1)}s instead of ${summary.avgFullSeconds.toFixed(1)}s (${pct(wall)}) |`,
    '',
    `Wall-clock time includes starting Playwright, the browser and one app server per worker (about a second), which a 22-test suite can't hide; on a suite that takes minutes, the time share approaches the test share.`,
    '',
    '## Hand-written bugs and harmless edits',
    '',
    ...table([...kinds('bug'), ...kinds('harmless')]),
    '',
    '## Structural changes',
    '',
    'The kinds of change that slipped through in the first review (top-level code after a function, renames into ignored folders, edits to the tool or its config), kept as permanent checks.',
    '',
    ...table(kinds('structural')),
    '',
    '## Generated mutants',
    '',
    `${mutantRows.length} one-line mutants (flipped comparisons and operators, changed numbers and strings, deleted statements) sampled from the app's browser and server code with a fixed seed. ${mutantRows.filter((r) => r.failing).length} broke at least one test; the rest survived the whole suite, so no selection could catch them.`,
    '',
    `Escaped: ${mutantRows.filter((r) => r.escaped).length}. Failing tests missed: ${mutantRows.reduce((n, r) => n + r.missed.length, 0)}. Average tests run: ${pct(avg(mutantRows.map((r) => r.selected / r.total)))}.`,
    '',
    ...table(mutantRows.filter((r) => r.failing || r.missed.length || r.escaped)),
    '',
    bundle ? 'Reproduce: `BUNDLE=1 npm run record && BUNDLE=1 npm run experiment`.' : 'Reproduce: `npm run record && npm run experiment` (`MUTANTS=200` for more). Bundled front end: [EXPERIMENT-BUNDLE.md](EXPERIMENT-BUNDLE.md).',
    '',
  ].join('\n');
  writeFileSync(bundle ? 'docs/EXPERIMENT-BUNDLE.md' : 'docs/EXPERIMENT.md', md);
  console.log(`\n${escaped.length} escaped; ${missedTests} of ${failingTests} failing tests missed; ${pct(share)} of tests run; wall time ${pct(wall)}. -> ${bundle ? 'docs/EXPERIMENT-BUNDLE.md' : 'docs/EXPERIMENT.md'}`);
}

main();
