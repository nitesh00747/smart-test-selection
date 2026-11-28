#!/usr/bin/env node
/**
 * tia: test impact analysis for the Playwright suite.
 *
 *   tia select                    which tests to run for the changes since the map's commit
 *        --format args            Playwright arguments, or ALL / NONE (default)
 *        --format explain         a readable report: why each test was picked
 *        --format json            the full selection
 *   tia run [-- <playwright args>]   print the report, then run Playwright on just those tests
 *   tia audit <selection.json> <results.json>
 *                                 after a full run: did the selection skip a test that failed?
 *   tia explain <file>[:<line>]   which tests run this file (or line)
 *   tia stats                     what the map covers
 *   tia build-map                 merge recorded fragments into .tia/map.json (npm run record does this)
 */
import { readFileSync } from 'node:fs';
import { buildMap, linesCoveredInFile, readMap, type CoverageMap } from './map.ts';
import { changesSince } from './diff.ts';
import { intersects } from './coverage.ts';
import { npx } from './proc.ts';
import { failingTests } from './report.ts';
import { playwrightArgs, selectTests, selectedKeys, type Selection } from './select.ts';

const [, , command, ...rest] = process.argv;
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};

function explainReport(sel: Selection, map: CoverageMap): string {
  const out: string[] = [`Changes since ${map.commit.slice(0, 12)} (the commit the coverage map was recorded at):`];
  for (const n of sel.notes) out.push(`  - ${n}`);
  if (sel.mode === 'all') {
    out.push('', `Run ALL ${sel.totalTests} tests, because:`);
    for (const r of sel.runAllBecause) out.push(`  - ${r}`);
    return out.join('\n');
  }
  if (sel.mode === 'none') {
    out.push('', `No test can be affected. Nothing to run (0 of ${sel.totalTests}).`);
    return out.join('\n');
  }
  out.push('', `Run ${sel.specFiles.length ? `${sel.specFiles.length} spec file(s) + ` : ''}${sel.tests.length} of ${sel.totalTests} tests:`);
  for (const f of sel.specFiles) out.push(`  * ${f} (whole file)`);
  for (const t of sel.tests) {
    out.push(`  * ${t.test.title}  [${t.test.file}:${t.test.line}]`);
    for (const w of t.why) out.push(`      because ${w}`);
  }
  return out.join('\n');
}

/**
 * Always diff against the map's own commit: the map's line numbers are only valid there.
 * (There is deliberately no --since: any other base would compare the wrong line numbers.)
 */
function currentSelection(map: CoverageMap): Selection {
  let changes;
  try {
    changes = changesSince(map.commit);
  } catch (e) {
    // e.g. a shallow clone, a map from a commit this checkout doesn't have, or a diff too big to read
    const missing = /bad object|unknown revision|bad revision|not a valid/i.test(String((e as { stderr?: string }).stderr ?? (e as Error).message));
    return {
      mode: 'all',
      runAllBecause: [missing ? `commit ${map.commit.slice(0, 12)} is not in this checkout, so the changes are unknown` : `git diff failed (${(e as Error).message.split('\n')[0]}), so the changes are unknown`],
      tests: [],
      specFiles: [],
      notes: [],
      totalTests: map.tests.length,
    };
  }
  return selectTests(changes, map);
}

function main() {
  if (rest.includes('--since')) throw new Error('--since was removed: a map can only be compared with the commit it was recorded at. Record a new map instead (npm run record).');
  switch (command) {
    case 'build-map': {
      const map = buildMap();
      const files = new Set(map.tests.flatMap((t) => Object.keys(t.files)));
      console.log(`Coverage map: ${map.tests.length} tests, ${files.size} files, commit ${map.commit.slice(0, 12)} -> .tia/map.json`);
      return;
    }
    case 'select': {
      const map = readMap();
      const sel = currentSelection(map);
      const format = flag('format') ?? 'args';
      if (format === 'json') console.log(JSON.stringify({ commit: map.commit, keys: [...selectedKeys(sel, map)], ...sel }, null, 2));
      else if (format === 'explain') console.log(explainReport(sel, map));
      else console.log(sel.mode === 'all' ? 'ALL' : sel.mode === 'none' ? 'NONE' : playwrightArgs(sel).join(' '));
      return;
    }
    case 'run': {
      const map = readMap();
      const sel = currentSelection(map);
      console.log(explainReport(sel, map) + '\n');
      if (sel.mode === 'none') return;
      const dd = rest.indexOf('--');
      const extra = dd >= 0 ? rest.slice(dd + 1) : [];
      const r = npx(['playwright', 'test', ...playwrightArgs(sel), ...extra], { stdio: 'inherit' });
      process.exitCode = r.status ?? 1;
      return;
    }
    case 'audit': {
      const [selFile, resultsFile] = rest;
      if (!selFile || !resultsFile) throw new Error('Usage: tia audit <selection.json from `tia select --format json`> <Playwright JSON report of a full run>');
      const sel = JSON.parse(readFileSync(selFile, 'utf8')) as { mode: string; keys: string[] };
      const failed = failingTests(JSON.parse(readFileSync(resultsFile, 'utf8')));
      const selected = new Set(sel.keys);
      const missed = failed.filter((k) => !selected.has(k));
      if (!failed.length) console.log('Audit: the full run passed; nothing to check.');
      else if (!missed.length) console.log(`Audit: all ${failed.length} failing test(s) were in the selection.`);
      else {
        console.log(`MISSED BY SELECTION: ${missed.length} of ${failed.length} failing test(s) were not selected for this change:`);
        for (const m of missed) console.log(`  * ${m}`);
        console.log(`${failed.length > missed.length ? 'The change was still caught by the selected tests' : 'Selection alone would have let this change through'}. Please report it: a rule needs fixing.`);
        process.exitCode = 1;
      }
      return;
    }
    case 'explain': {
      const target = rest[0];
      if (!target) throw new Error('Usage: tia explain <file>[:<line>]');
      const m = /^(.*?)(?::(\d+))?$/.exec(target)!;
      const [file, line] = [m[1], m[2] ? Number(m[2]) : undefined];
      const map = readMap();
      const users = map.tests.filter((t) => t.files[file]);
      const loaders = map.tests.filter((t) => t.files[file] || t.assets.includes(file));
      if (line !== undefined && map.structure[file] && intersects(map.structure[file].moduleLines, [line]).length) {
        console.log(`${file}:${line} is module-level code (it runs when the file loads), so a change there selects all ${loaders.length} tests that load the file.`);
        return;
      }
      const hits = line === undefined ? loaders : users.filter((t) => intersects(t.files[file], [line]).length);
      if (!hits.length) {
        console.log(`No recorded test runs ${target}. A change here would ${users.length ? 'select nothing (untested line)' : 'run ALL tests (unknown file)'}.`);
        return;
      }
      console.log(`${hits.length} of ${map.tests.length} tests run ${target}:`);
      for (const t of hits) console.log(`  * ${t.title}  [${t.file}:${t.line}]`);
      return;
    }
    case 'stats': {
      const map = readMap();
      const files = [...new Set(map.tests.flatMap((t) => Object.keys(t.files)))].sort();
      console.log(`Map of commit ${map.commit.slice(0, 12)}, recorded ${map.createdAt} (${map.recordings} recording(s)): ${map.tests.length} tests\n`);
      console.log('file'.padEnd(34), 'tests  lines run / lines in file');
      for (const f of files) {
        const users = map.tests.filter((t) => t.files[f]).length;
        const covered = linesCoveredInFile(map, f).reduce((n, [s, e]) => n + e - s + 1, 0);
        let total = '?';
        try {
          total = String(readFileSync(f, 'utf8').split('\n').length);
        } catch {
          // deleted since the map was recorded
        }
        console.log(f.padEnd(34), String(users).padStart(5), `  ${covered} / ${total}`);
      }
      return;
    }
    default:
      console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n\/\*\*?/, '').replace(/^ \* ?/gm, ''));
      process.exitCode = command ? 1 : 0;
  }
}

// `tia stats | head` closes the pipe early; that is not an error
process.stdout.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EPIPE') process.exit(0);
  throw e;
});

try {
  main();
} catch (e) {
  console.error(`tia: ${(e as Error).message}`);
  process.exitCode = 2;
}
