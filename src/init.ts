/**
 * tia init: set a project up in a minute. Asks a few questions (or takes flags), writes .tia.json,
 * optionally a GitHub Actions workflow, and prints the two code changes left to make.
 *
 *   tia init                     ask
 *   tia init --yes               take the detected defaults
 *        --test-dir tests        where the Playwright specs are
 *        --serve /assets/=dist/assets/,/=public/
 *                                which folder each URL prefix is served from
 *        --node-server           the app is a Node server (coverage through --import smart-test-selection/node)
 *        --workflow              also write .github/workflows/tia.yml
 *        --force                 overwrite an existing .tia.json
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import type { Config, ServeMapping } from './config.ts';

const has = (args: string[], f: string) => args.includes(`--${f}`);
const value = (args: string[], f: string) => {
  const i = args.indexOf(`--${f}`);
  return i >= 0 ? args[i + 1] : undefined;
};

/** testDir from playwright.config.*, or the usual folder names. */
export function detectTestDir(root = '.'): string {
  for (const name of ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs', 'playwright.config.cjs']) {
    const file = path.join(root, name);
    if (!existsSync(file)) continue;
    const m = /testDir\s*:\s*['"`]([^'"`]+)['"`]/.exec(readFileSync(file, 'utf8'));
    if (m) return m[1].replace(/^\.\//, '').replace(/\/+$/, '');
  }
  return ['tests', 'e2e', 'test'].find((d) => existsSync(path.join(root, d))) ?? 'tests';
}

/** "/assets/=dist/assets/,/=public/" -> serve mappings */
export function parseServe(text: string): ServeMapping[] {
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((pair) => {
      const [url, dir] = pair.split('=');
      if (!url?.startsWith('/') || dir === undefined) throw new Error(`"${pair}" should look like /url-prefix/=folder/`);
      return { url, dir };
    });
}

export const WORKFLOW = `# Smart test selection: main records which code each test runs; pull requests run only the tests
# their change can affect. Guide: https://github.com/nitesh00747/smart-test-selection/blob/main/docs/ADOPT.md
name: UI tests

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  ui-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 } # selection compares with the commit the map was recorded at
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npx playwright install --with-deps chromium
      # main: full run with coverage (and an audit of what selection would have skipped)
      # pull requests: only the affected tests (everything, until main has recorded a map)
      - uses: nitesh00747/smart-test-selection@main
        with:
          mode: \${{ github.event_name == 'push' && 'record' || 'select' }}
`;

export async function init(args: string[], root = '.') {
  const configFile = path.join(root, '.tia.json');
  if (existsSync(configFile) && !has(args, 'force')) {
    console.log('.tia.json already exists. Run `tia doctor` to check it, or `tia init --force` to start over.');
    return;
  }
  const interactive = process.stdin.isTTY && !has(args, 'yes');
  const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
  const ask = async (q: string, def: string) => (rl ? (await rl.question(`${q} [${def}]: `)).trim() || def : def);

  try {
    const testDir = value(args, 'test-dir') ?? (await ask('Folder with your Playwright tests', detectTestDir(root)));
    const guessServe = ['public', 'static', 'web', 'dist'].find((d) => existsSync(path.join(root, d)));
    const serve = parseServe(value(args, 'serve') ?? (await ask('Where is your browser code served from? /url-prefix/=folder/ (comma-separated, "-" to skip)', guessServe ? `/=${guessServe}/` : '-')).replace(/^-$/, ''));
    const nodeServer = has(args, 'node-server') || (interactive && /^y/i.test(await ask('Is your app server a Node app? (y/n)', 'y')));
    const workflow = has(args, 'workflow') || (interactive && /^y/i.test(await ask('Write a GitHub Actions workflow? (y/n)', 'y')));

    const config: Partial<Config> = {
      testDir,
      serve,
      servers: nodeServer ? ['http://127.0.0.1:9339'] : [],
      // one shared app server can only tell tests apart if they run one at a time while recording
      recordArgs: nodeServer ? ['--workers=1'] : [],
      runAll: [],
      ignore: ['**/*.md', 'docs/**'],
    };
    writeFileSync(configFile, JSON.stringify(config, null, 2) + '\n');
    console.log('\n✅ wrote .tia.json');

    const gitignore = path.join(root, '.gitignore');
    if (!existsSync(gitignore) || !/^\.tia\/?$/m.test(readFileSync(gitignore, 'utf8'))) {
      appendFileSync(gitignore, `${existsSync(gitignore) && !readFileSync(gitignore, 'utf8').endsWith('\n') ? '\n' : ''}.tia/\n`);
      console.log('✅ added .tia/ to .gitignore');
    }
    if (workflow) {
      const wf = path.join(root, '.github', 'workflows', 'tia.yml');
      if (existsSync(wf)) console.log('⚠️  .github/workflows/tia.yml exists, left as it is');
      else {
        mkdirSync(path.dirname(wf), { recursive: true });
        writeFileSync(wf, WORKFLOW);
        console.log('✅ wrote .github/workflows/tia.yml');
      }
    }

    const specs = existsSync(path.join(root, testDir)) ? readdirSync(path.join(root, testDir)).filter((f) => /\.spec\.[jt]s$/.test(f)) : [];
    console.log(`
Two changes left:

  1. In your tests (or your fixtures file), import test from the package:
       import { test, expect } from 'smart-test-selection/playwright';
     Already extending test? Wrap it:  export const test = withTia(base.extend({ ... }));
     ${specs.length ? `(${specs.length} spec file(s) in ${testDir}/)` : ''}
${
  nodeServer
    ? `
  2. Start your app server with the coverage hook (it does nothing unless recording):
       node --import smart-test-selection/node server.js
     e.g. in playwright.config webServer.command, with TIA_CONTROL_PORT=9339 in its env.
`
    : `
  2. Your server isn't Node: add a "collectors" entry for its coverage tool (JaCoCo, Coverlet...),
     see docs/ADOPT.md, or skip it and select on browser code only.
`
}
Then:  npx tia doctor   ->   git commit   ->   npx tia record   ->   change code   ->   npx tia run`);
  } finally {
    rl?.close();
  }
}
