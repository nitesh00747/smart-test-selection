/**
 * Recording (TIA_RECORD=1): for each test, which code it ran and which files it loaded.
 *
 *   browser code: Chromium's V8 coverage of the test's page, read back through source maps when the
 *                 page runs a bundle (Vite, webpack, esbuild); URLs become files through `serve`
 *   stylesheets:  Chromium's CSS coverage: which rules the page used
 *   Node servers: V8 coverage from apps started with --import smart-test-selection/node (`servers`)
 *   other servers: coverage commands (`collectors`), e.g. JaCoCo or Coverlet
 *   anything else the test's browser contexts loaded (other pages, popups, workers, HTML, images):
 *                 the whole file counts, because there is no line coverage for it
 *
 * One JSON fragment per test (and per repeat) lands in .tia/fragments; `tia record` merges them.
 */
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, BrowserContext, Page, TestInfo } from '@playwright/test';
import { fileForUrl, type Collector, type Config } from './config.ts';
import { cssUsedLines, executedLines, structureOf, topLevelRan, type FileStructure, type LineRanges, type V8Function } from './coverage.ts';
import { readReport } from './formats.ts';
import { FRAGMENTS_DIR, MAP_VERSION, writeJson, type Fragment } from './map.ts';
import { mapBundleCoverage, sourceMappingURL, type RawSourceMap } from './sourcemap.ts';

type ServerScript = { url: string; functions: V8Function[] };
type Collected = { files: Record<string, LineRanges>; structure: Record<string, FileStructure>; unmapped: Set<string> };

export type RecordContext = { root: string; config: Config; servers: string[] };

const rel = (root: string, abs: string) => path.relative(root, abs).split(path.sep).join('/');
const inProject = (file: string) => file && !file.startsWith('..') && !path.isAbsolute(file) && !file.includes('node_modules/');
const wholeFile = (root: string, file: string): LineRanges => [[1, readFileSync(path.join(root, file), 'utf8').split('\n').length]];

/** POST <server>/coverage: the coverage since the last call. */
export async function serverCoverage(server: string): Promise<ServerScript[]> {
  let res: Response;
  try {
    res = await fetch(new URL('/coverage', server), { method: 'POST' });
  } catch (e) {
    throw new Error(`No coverage at ${server}. Start the app with: node --import smart-test-selection/node <your server>, and TIA_CONTROL_PORT=${new URL(server).port || 9339} (${(e as Error).message})`);
  }
  if (!res.ok) throw new Error(`${server}/coverage answered ${res.status}: is it the smart-test-selection control endpoint?`);
  return (await res.json()) as ServerScript[];
}

/** Run a collector's snapshot command and read its report. */
export function collectorCoverage(root: string, c: Collector): Record<string, LineRanges> {
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-collector-'));
  const out = path.join(dir, `snapshot.${c.format === 'lcov' ? 'info' : 'xml'}`);
  try {
    execSync(c.snapshot.replaceAll('{out}', JSON.stringify(out)), { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
    if (!existsSync(out)) throw new Error(`collector "${c.name}" wrote no file to {out}`);
    return readReport(c.format, readFileSync(out, 'utf8'), root, c.sourceRoots);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Drop whatever ran before (app startup, health checks): nobody's test. */
export async function drain(ctx: RecordContext) {
  for (const s of ctx.servers) await serverCoverage(s);
  for (const c of ctx.config.collectors) collectorCoverage(ctx.root, c);
}

function addServer(ctx: RecordContext, out: Collected, scripts: ServerScript[]) {
  for (const s of scripts) {
    const abs = fileURLToPath(s.url);
    const key = rel(ctx.root, abs);
    if (!inProject(key) || !existsSync(abs)) continue;
    const source = readFileSync(abs, 'utf8');
    out.structure[key] = { ...structureOf(source, s.functions), runtime: 'server', ...(topLevelRan(source, s.functions) ? { loadedDuringTest: true } : {}) };
    const lines = executedLines(source, s.functions);
    if (lines.length) out.files[key] = lines;
  }
}

async function loadSourceMap(scriptUrl: string, source: string): Promise<RawSourceMap | undefined> {
  const ref = sourceMappingURL(source);
  if (!ref) return undefined;
  if (ref.startsWith('data:')) {
    const comma = ref.indexOf(',');
    const data = ref.slice(comma + 1);
    return JSON.parse(ref.slice(0, comma).endsWith(';base64') ? Buffer.from(data, 'base64').toString('utf8') : decodeURIComponent(data));
  }
  const res = await fetch(new URL(ref, scriptUrl));
  return res.ok ? ((await res.json()) as RawSourceMap) : undefined;
}

/** Where a source map lives in the project: its sources are relative to that (unless it sets sourceRoot). */
function mapLocation(ctx: RecordContext, scriptUrl: string, source: string): string {
  const ref = sourceMappingURL(source);
  const mapUrl = ref && !ref.startsWith('data:') ? new URL(ref, scriptUrl) : new URL(scriptUrl);
  return fileForUrl(ctx.config.serve, mapUrl.pathname) ?? `${fileForUrl(ctx.config.serve, new URL(scriptUrl).pathname) ?? 'unknown'}.map`;
}

const FILE_TYPES = new Set(['document', 'script', 'stylesheet', 'image', 'font', 'media', 'manifest', 'texttrack']);

/** Every browser context of the test: the default one, plus any made with browser.newContext/newPage. */
function trackContexts(browser: Browser, first: BrowserContext, mainPage: Page, onResponse: (url: string, fromMainPage: boolean) => void) {
  const contexts = new Set<BrowserContext>();
  const watch = (c: BrowserContext) => {
    if (contexts.has(c)) return;
    contexts.add(c);
    // all pages, popups and workers of the context; requests from workers have no frame
    c.on('response', (r) => {
      if (!FILE_TYPES.has(r.request().resourceType())) return; // API calls (fetch/xhr) are not files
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

export async function recordTest(ctx: RecordContext, browser: Browser, page: Page, baseURL: string | undefined, testInfo: TestInfo, run: () => Promise<void>) {
  const origin = baseURL ? new URL(baseURL).origin : undefined;
  const sameOrigin = (u: URL) => !origin || u.origin === origin;
  const loaded = new Set<string>(); // URL paths loaded by any page/worker of the test
  const loadedElsewhere = new Set<string>(); // ...by a page or worker other than the main page
  const untrack = trackContexts(browser, page.context(), page, (url, fromMainPage) => {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || !sameOrigin(u)) return;
    loaded.add(u.href);
    if (!fromMainPage) loadedElsewhere.add(u.href);
  });
  await drain(ctx);
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  await page.coverage.startCSSCoverage({ resetOnNavigation: false });

  try {
    await run();
  } finally {
    untrack();
  }

  const out: Collected = { files: {}, structure: {}, unmapped: new Set() };
  for (const s of ctx.servers) addServer(ctx, out, await serverCoverage(s));
  for (const c of ctx.config.collectors) Object.assign(out.files, collectorCoverage(ctx.root, c));

  const covered = new Set<string>(); // script URLs with line coverage from the main page
  const bundled = new Set<string>(); // sources inside a loaded bundle that this test ran no line of
  for (const entry of await page.coverage.stopJSCoverage()) {
    const u = new URL(entry.url);
    if (!/^https?:$/.test(u.protocol) || !sameOrigin(u) || !entry.source) continue;
    covered.add(u.href);
    const map = await loadSourceMap(entry.url, entry.source);
    if (map) {
      for (const [file, m] of Object.entries(mapBundleCoverage(entry.source, entry.functions, map, mapLocation(ctx, entry.url, entry.source)))) {
        if (!inProject(file) || !existsSync(path.join(ctx.root, file))) continue;
        out.structure[file] = m.structure;
        if (m.lines.length) out.files[file] = m.lines;
        else bundled.add(file);
      }
      continue;
    }
    const file = fileForUrl(ctx.config.serve, u.pathname);
    if (!file || !existsSync(path.join(ctx.root, file))) {
      out.unmapped.add(u.pathname);
      continue;
    }
    out.structure[file] = structureOf(entry.source, entry.functions);
    const lines = executedLines(entry.source, entry.functions);
    if (lines.length) out.files[file] = lines;
  }
  for (const entry of await page.coverage.stopCSSCoverage()) {
    const u = new URL(entry.url);
    if (!/^https?:$/.test(u.protocol) || !sameOrigin(u) || !entry.text) continue;
    const file = fileForUrl(ctx.config.serve, u.pathname);
    if (!file || !existsSync(path.join(ctx.root, file))) {
      out.unmapped.add(u.pathname);
      continue;
    }
    const lines = cssUsedLines(entry.text, entry.ranges);
    if (lines.length) out.files[file] = lines;
  }

  // Everything else loaded: HTML and images as assets; scripts without line coverage, whole
  const assets = new Set<string>(bundled);
  for (const href of loaded) {
    const u = new URL(href);
    if (u.pathname.endsWith('.map')) continue;
    const isScript = /\.m?js$/.test(u.pathname);
    if (isScript && covered.has(href) && !loadedElsewhere.has(href)) continue; // line coverage from the main page
    if (isScript) {
      // what was served may be a bundle even if a file of that name exists on disk: ask for its source map
      const source = await (await fetch(href)).text().catch(() => '');
      const map = source ? await loadSourceMap(href, source).catch(() => undefined) : undefined;
      if (map) {
        for (const src of Object.keys(mapBundleCoverage(source, [], map, mapLocation(ctx, href, source)))) {
          if (inProject(src) && existsSync(path.join(ctx.root, src))) out.files[src] = wholeFile(ctx.root, src);
        }
        continue;
      }
    }
    const file = fileForUrl(ctx.config.serve, u.pathname);
    if (!file || !existsSync(path.join(ctx.root, file))) {
      out.unmapped.add(u.pathname);
      continue;
    }
    if (isScript) out.files[file] = wholeFile(ctx.root, file);
    else assets.add(file);
  }

  const file = rel(ctx.root, testInfo.file);
  const titles = testInfo.titlePath.slice(1); // [file, ...describe blocks, title]
  const id = `${file} > ${titles.join(' > ')}`;
  const fragment: Fragment = {
    version: MAP_VERSION,
    id,
    title: titles.join(' > '),
    file,
    line: testInfo.line,
    files: out.files,
    assets: [...assets].sort(),
    structure: out.structure,
    unmapped: [...out.unmapped].sort(),
  };
  const name = `${createHash('sha1').update(id).digest('hex').slice(0, 12)}.${testInfo.repeatEachIndex}`;
  writeJson(path.join(ctx.root, FRAGMENTS_DIR, `${name}.json`), fragment);
}
