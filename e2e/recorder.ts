/**
 * Recording mode (TIA_RECORD=1): for each test, which code it ran and which files it loaded.
 *
 *   browser code: Chromium's V8 coverage of the test's page (page.coverage), read back through
 *                 source maps when the page runs a bundle
 *   stylesheets:  Chromium's CSS coverage: which rules the page used
 *   server code:  the app's own V8 coverage, read and reset through POST /__tia/coverage
 *   everything else the test's browser contexts loaded (other pages, popups, workers, HTML, images):
 *                 the whole file counts, because there is no line coverage for it
 *
 * One JSON fragment per test (and per repeat) lands in .tia/fragments; `tia build-map` merges them.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Browser, BrowserContext, Page, TestInfo } from '@playwright/test';
import { cssUsedLines, executedLines, structureOf, topLevelRan, type FileStructure, type LineRanges, type V8Function } from '../src/coverage.ts';
import { FRAGMENTS_DIR, writeJson, type Fragment } from '../src/map.ts';
import { mapBundleCoverage, sourceMappingURL, type RawSourceMap } from '../src/sourcemap.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = 'app/public';

type ServerScript = { url: string; functions: V8Function[] };
type Collected = { files: Record<string, LineRanges>; structure: Record<string, FileStructure> };

const rel = (abs: string) => path.relative(ROOT, abs).split(path.sep).join('/');

/** "/js/cart.js" -> "app/public/js/cart.js"; "/" -> "app/public/index.html" */
function publicFile(urlPath: string): string {
  return `${PUBLIC}${urlPath === '/' ? '/index.html' : urlPath}`;
}

const wholeFile = (file: string): LineRanges => [[1, readFileSync(path.join(ROOT, file), 'utf8').split('\n').length]];

export async function serverCoverage(baseURL: string): Promise<ServerScript[]> {
  const res = await fetch(new URL('/__tia/coverage', baseURL), { method: 'POST' });
  if (!res.ok) throw new Error(`Recording needs the app started with TIA_COVERAGE=1 (POST /__tia/coverage gave ${res.status})`);
  return (await res.json()) as ServerScript[];
}

function addServer(out: Collected, scripts: ServerScript[]) {
  for (const s of scripts) {
    const file = fileURLToPath(s.url);
    const source = readFileSync(file, 'utf8');
    const key = rel(file);
    out.structure[key] = { ...structureOf(source, s.functions), runtime: 'server', ...(topLevelRan(source, s.functions) ? { loadedDuringTest: true } : {}) };
    const lines = executedLines(source, s.functions);
    if (lines.length) out.files[key] = lines;
  }
}

async function loadSourceMap(scriptUrl: string, source: string): Promise<RawSourceMap | undefined> {
  const ref = sourceMappingURL(source);
  if (!ref || ref.startsWith('data:')) return undefined;
  const res = await fetch(new URL(ref, scriptUrl));
  return res.ok ? ((await res.json()) as RawSourceMap) : undefined;
}

/** Every browser context of the test: the default one, plus any made with browser.newContext/newPage. */
function trackContexts(browser: Browser, first: BrowserContext, onResponse: (url: string, fromMainPage: boolean) => void, mainPage: Page) {
  const contexts = new Set<BrowserContext>();
  const watch = (c: BrowserContext) => {
    if (contexts.has(c)) return;
    contexts.add(c);
    // all pages, popups and workers of the context; requests from workers have no frame
    c.on('response', (r) => {
      let fromMainPage = false;
      try {
        fromMainPage = r.frame().page() === mainPage;
      } catch {
        // a worker's request
      }
      onResponse(r.url(), fromMainPage);
    });
  };
  watch(first);
  const newContext = browser.newContext.bind(browser);
  const newPage = browser.newPage.bind(browser);
  browser.newContext = async (...a) => {
    const c = await newContext(...a);
    watch(c);
    return c;
  };
  browser.newPage = async (...a) => {
    const p = await newPage(...a);
    watch(p.context());
    return p;
  };
  return () => {
    browser.newContext = newContext;
    browser.newPage = newPage;
  };
}

export async function recordTest(browser: Browser, page: Page, baseURL: string, testInfo: TestInfo, run: () => Promise<void>) {
  const origin = new URL(baseURL).origin;
  const loaded = new Set<string>(); // same-origin URL paths loaded by any page/worker of the test
  const loadedElsewhere = new Set<string>(); // ...by a page or worker other than the main page
  const untrack = trackContexts(
    browser,
    page.context(),
    (url, fromMainPage) => {
      const u = new URL(url);
      if (u.origin !== origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/__tia/')) return;
      loaded.add(u.pathname);
      if (!fromMainPage) loadedElsewhere.add(u.pathname);
    },
    page,
  );
  await serverCoverage(baseURL); // drop counts left over from before this test
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  await page.coverage.startCSSCoverage({ resetOnNavigation: false });

  try {
    await run();
  } finally {
    untrack();
  }

  const out: Collected = { files: {}, structure: {} };
  addServer(out, await serverCoverage(baseURL));

  const covered = new Set<string>(); // URL paths with line coverage from the main page
  const bundled = new Set<string>(); // sources inside a loaded bundle that this test ran no line of
  for (const entry of await page.coverage.stopJSCoverage()) {
    const u = new URL(entry.url);
    if (u.origin !== origin || !entry.source) continue;
    covered.add(u.pathname);
    const map = await loadSourceMap(entry.url, entry.source);
    if (map) {
      for (const [file, m] of Object.entries(mapBundleCoverage(entry.source, entry.functions, map, publicFile(u.pathname) + '.map'))) {
        out.structure[file] = m.structure;
        if (m.lines.length) out.files[file] = m.lines;
        else bundled.add(file); // loaded as part of the bundle, though none of its lines ran
      }
      continue;
    }
    const file = publicFile(u.pathname);
    out.structure[file] = structureOf(entry.source, entry.functions);
    const lines = executedLines(entry.source, entry.functions);
    if (lines.length) out.files[file] = lines;
  }
  for (const entry of await page.coverage.stopCSSCoverage()) {
    const u = new URL(entry.url);
    if (u.origin !== origin || !entry.text) continue;
    const lines = cssUsedLines(entry.text, entry.ranges);
    if (lines.length) out.files[publicFile(u.pathname)] = lines;
  }

  // Scripts with no line coverage (other pages, popups, workers): the whole file
  const assets = new Set<string>(bundled);
  for (const urlPath of loaded) {
    const file = publicFile(urlPath);
    if (!/\.m?js$/.test(urlPath)) {
      if (!urlPath.endsWith('.map')) assets.add(file);
      continue;
    }
    // Line coverage exists only for the main page: a script another page or a worker ran counts whole
    if (covered.has(urlPath) && !loadedElsewhere.has(urlPath)) continue;
    // What was served may be a bundle even if a file of that name exists on disk: ask for its source map
    const source = await (await fetch(new URL(urlPath, baseURL))).text();
    const map = await loadSourceMap(new URL(urlPath, baseURL).href, source);
    if (map) for (const src of Object.keys(mapBundleCoverage(source, [], map, file + '.map'))) out.files[src] = wholeFile(src);
    else if (existsSync(path.join(ROOT, file))) out.files[file] = wholeFile(file);
  }

  const file = rel(testInfo.file);
  const titles = testInfo.titlePath.slice(1); // [file, ...describe blocks, title]
  const id = `${file} > ${titles.join(' > ')}`;
  const fragment: Fragment = { id, title: titles.join(' > '), file, line: testInfo.line, files: out.files, assets: [...assets].sort(), structure: out.structure };
  const name = `${createHash('sha1').update(id).digest('hex').slice(0, 12)}.${testInfo.repeatEachIndex}`;
  writeJson(path.join(ROOT, FRAGMENTS_DIR, `${name}.json`), fragment);
}
