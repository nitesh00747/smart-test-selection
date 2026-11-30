/**
 * tia doctor: is this project set up right? Each check says what's wrong and how to fix it.
 * Exit code 1 when something blocks selection (❌); warnings (⚠️) don't.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { loadConfig, type Config } from './config.ts';
import { dirtyFiles } from './diff.ts';
import { detectTestDir } from './init.ts';
import { MAP_FILE, MAP_VERSION, type CoverageMap } from './map.ts';

type Level = 'ok' | 'warn' | 'fail';
const ICON: Record<Level, string> = { ok: '✅', warn: '⚠️ ', fail: '❌' };

function filesUnder(dir: string, depth = 4): string[] {
  if (depth < 0 || !existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name.startsWith('.')) return [];
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? filesUnder(p, depth - 1) : [p];
  });
}

const git = (args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

export function doctor(root = '.'): boolean {
  const results: [Level, string, string?][] = [];
  const check = (level: Level, what: string, fix?: string) => results.push([level, what, fix]);

  // Node and git
  const major = Number(process.versions.node.split('.')[0]);
  check(major >= 22 ? 'ok' : 'fail', `Node ${process.versions.node}`, major >= 22 ? undefined : 'Use Node 22 or newer');
  let inGit = true;
  try {
    git(['rev-parse', '--is-inside-work-tree']);
    check('ok', 'git repository');
  } catch {
    inGit = false;
    check('fail', 'not a git repository', 'Selection compares with a commit: run this inside your repo');
  }

  // Config
  let config: Config | undefined;
  if (!existsSync(path.join(root, '.tia.json'))) check('warn', 'no .tia.json (using defaults)', 'Run `npx tia init`');
  try {
    config = loadConfig(path.join(root, '.tia.json'));
    if (existsSync(path.join(root, '.tia.json'))) check('ok', '.tia.json is valid');
  } catch (e) {
    check('fail', (e as Error).message, 'Fix .tia.json (or `npx tia init --force`)');
  }

  if (config) {
    // Tests and the fixture
    const testDir = path.join(root, config.testDir);
    const specs = filesUnder(testDir).filter((f) => new RegExp(config!.testMatch).test(f));
    check(specs.length ? 'ok' : 'fail', `${specs.length} spec file(s) in ${config.testDir}/`, specs.length ? undefined : `Set "testDir" (and "testMatch") in .tia.json to where your specs are`);
    const pwDir = detectTestDir(root);
    if (pwDir !== config.testDir.replace(/^\.\//, '').replace(/\/+$/, '')) {
      check('warn', `playwright.config uses testDir "${pwDir}", .tia.json says "${config.testDir}"`, 'Make them the same: selection and audits name tests by their path in that folder');
    }
    try {
      createRequire(path.resolve(root, 'package.json')).resolve('@playwright/test');
      check('ok', '@playwright/test installed');
    } catch {
      check('fail', '@playwright/test not found', 'npm i -D @playwright/test');
    }
    const usesFixture = filesUnder(testDir).some((f) => /\.[jt]s$/.test(f) && /smart-test-selection\/playwright|withTia\(/.test(readFileSync(f, 'utf8')));
    check(
      usesFixture ? 'ok' : 'fail',
      usesFixture ? 'tests use the recording fixture' : 'no test imports the recording fixture',
      usesFixture ? undefined : "In your specs or fixtures file: import { test, expect } from 'smart-test-selection/playwright'",
    );

    // Where browser files come from
    if (!config.serve.length) check('warn', 'no "serve" mappings: browser code will not be mapped to files', 'Add e.g. "serve": [{ "url": "/", "dir": "public/" }] to .tia.json');
    for (const s of config.serve) {
      const ok = existsSync(path.join(root, s.dir));
      check(ok ? 'ok' : 'warn', `serve ${s.url} -> ${s.dir}${ok ? '' : ' (folder not found)'}`, ok ? undefined : 'Fix the folder, or build the front end first if it is a build output');
    }

    // Server coverage: the hook in a start command (config, package.json, or a fixture that starts the app)
    const places = [
      path.join(root, 'package.json'),
      ...['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs'].map((f) => path.join(root, f)),
      ...filesUnder(testDir),
    ].filter((f) => existsSync(f) && statSync(f).isFile());
    const hooked = places.some((f) => /smart-test-selection\/node/.test(readFileSync(f, 'utf8')));
    if (hooked) check('ok', `server coverage hook found (--import smart-test-selection/node)${config.servers.length ? '' : ', control URLs given by a fixture (tiaServers)'}`);
    else if (config.servers.length) {
      check('warn', '"servers" is set, but no start command with --import smart-test-selection/node was found', 'Start the app with: node --import smart-test-selection/node <server> (TIA_CONTROL_PORT=9339)');
    } else if (!config.collectors.length) {
      check('warn', 'no server coverage: only browser code will select tests', 'Node: add "servers" (see `tia init`). Java/.NET: add a "collectors" entry (docs/ADOPT.md)');
    }
    for (const c of config.collectors) check('ok', `collector "${c.name}" (${c.format})`);

    // Git hygiene
    let ignored = false;
    if (inGit) {
      try {
        git(['check-ignore', '-q', path.join(root, '.tia', 'map.json')]);
        ignored = true;
      } catch {
        // not ignored
      }
    }
    check(ignored ? 'ok' : 'warn', ignored ? '.tia/ is git-ignored' : '.tia/ is not git-ignored', ignored ? undefined : 'Add .tia/ to .gitignore (the map is a build output)');
  }

  // The map
  const mapFile = path.join(root, MAP_FILE);
  if (!existsSync(mapFile)) check('warn', 'no coverage map yet: every run selects all tests', 'Commit, then `npx tia record`');
  else {
    const map = JSON.parse(readFileSync(mapFile, 'utf8')) as CoverageMap;
    if (map.version !== MAP_VERSION) check('fail', `map is version ${map.version}, this tool reads ${MAP_VERSION}`, 'npx tia record');
    else {
      check(map.tests.length ? 'ok' : 'fail', `map: ${map.tests.length} tests, commit ${map.commit.slice(0, 12)}`, map.tests.length ? undefined : 'No test was recorded: check the fixture import above');
      if (inGit) {
        try {
          const behind = Number(git(['rev-list', '--count', `${map.commit}..HEAD`]));
          check(behind > 50 ? 'warn' : 'ok', `map is ${behind} commit(s) behind HEAD`, behind > 50 ? 'Record more often (every merge to main) so selections stay small' : undefined);
        } catch {
          check('fail', `map commit ${map.commit.slice(0, 12)} is not in this checkout`, 'Fetch full history (fetch-depth: 0), or record again');
        }
      }
      const noServerFiles = map.tests.length > 0 && !Object.values(map.structure).some((s) => s.runtime === 'server') && config?.servers.length;
      if (noServerFiles) check('warn', 'the map has no server files although "servers" is set', 'Was the app started with --import smart-test-selection/node during `tia record`?');
      if (map.unmapped?.length) {
        check('warn', `${map.unmapped.length} URL(s) loaded by the browser aren't mapped to files: ${map.unmapped.slice(0, 5).join(', ')}${map.unmapped.length > 5 ? ', ...' : ''}`, 'Add "serve" entries in .tia.json for their URL prefixes');
      }
    }
  }
  if (inGit) {
    const dirty = dirtyFiles(root);
    if (dirty.length) check('warn', `${dirty.length} uncommitted change(s): \`tia record\` needs a clean tree`, 'Commit or stash before recording');
  }

  for (const [level, what, fix] of results) console.log(`${ICON[level]} ${what}${fix ? `\n     -> ${fix}` : ''}`);
  const fails = results.filter(([l]) => l === 'fail').length;
  const warns = results.filter(([l]) => l === 'warn').length;
  console.log(`\n${fails ? `${fails} problem(s) to fix` : 'Ready'}${warns ? `, ${warns} warning(s)` : ''}.`);
  return fails === 0;
}
