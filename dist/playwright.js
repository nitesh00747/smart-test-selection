import {
  FRAGMENTS_DIR,
  MAP_VERSION,
  charCounts,
  cssUsedLines,
  dedupeSpans,
  executedLines,
  fileForUrl,
  insideFunction,
  lineStarts,
  loadConfig,
  structureOf,
  toRanges,
  topLevelRan,
  writeJson
} from "./chunks/chunk-4MVQ542Z.js";

// src/playwright.ts
import path4 from "node:path";
import { test as base } from "@playwright/test";

// src/recorder.ts
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync as existsSync2, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path3 from "node:path";
import { fileURLToPath } from "node:url";

// src/formats.ts
import { existsSync } from "node:fs";
import path from "node:path";
var attr = (tag, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
function parseLcov(text) {
  const out = {};
  let file = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("SF:")) file = line.slice(3);
    else if (line.startsWith("DA:") && file) {
      const [n, hits] = line.slice(3).split(",");
      if (Number(hits) > 0) (out[file] ??= []).push(Number(n));
    } else if (line === "end_of_record") file = "";
  }
  return out;
}
function parseCobertura(xml) {
  const sources = [...xml.matchAll(/<source>([^<]*)<\/source>/g)].map((m) => m[1].trim());
  const lines = {};
  for (const m of xml.matchAll(/<class\b([^>]*)>([\s\S]*?)<\/class>/g)) {
    const file = attr(m[1], "filename");
    if (!file) continue;
    for (const l of m[2].matchAll(/<line\b([^>]*?)\/?>/g)) {
      if (Number(attr(l[1], "hits")) > 0) (lines[file] ??= []).push(Number(attr(l[1], "number")));
    }
  }
  return { lines, sources };
}
function parseJacoco(xml) {
  const lines = {};
  for (const pkg of xml.matchAll(/<package\b([^>]*)>([\s\S]*?)<\/package>/g)) {
    const dir = attr(pkg[1], "name") ?? "";
    for (const sf of pkg[2].matchAll(/<sourcefile\b([^>]*)>([\s\S]*?)<\/sourcefile>/g)) {
      const file = dir ? `${dir}/${attr(sf[1], "name")}` : String(attr(sf[1], "name"));
      for (const l of sf[2].matchAll(/<line\b([^>]*?)\/?>/g)) {
        if (Number(attr(l[1], "ci")) > 0) (lines[file] ??= []).push(Number(attr(l[1], "nr")));
      }
    }
  }
  return lines;
}
function readReport(format, text, root, sourceRoots = []) {
  let lines;
  let roots = sourceRoots;
  if (format === "lcov") lines = parseLcov(text);
  else if (format === "jacoco") lines = parseJacoco(text);
  else {
    const c = parseCobertura(text);
    lines = c.lines;
    roots = [...sourceRoots, ...c.sources];
  }
  const out = {};
  for (const [file, ns] of Object.entries(lines)) {
    const candidates = path.isAbsolute(file) ? [file] : ["", ...roots].map((r) => path.resolve(root, r, file));
    const found = candidates.find((c) => existsSync(c));
    if (!found) continue;
    const rel2 = path.relative(root, found).split(path.sep).join("/");
    if (rel2.startsWith("..")) continue;
    out[rel2] = toRanges(ns);
  }
  return out;
}

// src/sourcemap.ts
import path2 from "node:path";
var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function decodeMappings(mappings) {
  const out = [];
  let source = 0;
  let line = 0;
  let col = 0;
  let genLine = 0;
  for (const group of mappings.split(";")) {
    let genCol = 0;
    for (const seg of group.split(",")) {
      if (!seg) continue;
      const values = [];
      let value = 0;
      let shift = 0;
      for (const ch of seg) {
        const digit = B64.indexOf(ch);
        if (digit < 0) throw new Error(`Bad source map character "${ch}"`);
        value += (digit & 31) << shift;
        if (digit & 32) shift += 5;
        else {
          values.push(value & 1 ? -(value >>> 1) : value >>> 1);
          value = 0;
          shift = 0;
        }
      }
      genCol += values[0];
      if (values.length >= 4) {
        source += values[1];
        line += values[2];
        col += values[3];
        out.push({ genLine, genCol, source, line, col });
      }
    }
    genLine++;
  }
  return out;
}
function mapBundleCoverage(bundle, functions, map, mapFile) {
  const starts = lineStarts(bundle);
  const counts = charCounts(bundle, functions);
  const inside = insideFunction(bundle, functions);
  const sourcePaths = map.sources.map((s) => path2.posix.normalize(map.sourceRoot ? path2.posix.join(map.sourceRoot, s) : path2.posix.join(path2.posix.dirname(mapFile), s)));
  const segments = decodeMappings(map.mappings).filter((s) => s.genLine < starts.length).map((s) => ({ genOffset: starts[s.genLine] + s.genCol, source: s.source, line: s.line + 1 }));
  const executed = /* @__PURE__ */ new Map();
  const moduleLevel = /* @__PURE__ */ new Map();
  const push = (m, k, from, to = from) => {
    const list = m.get(k) ?? m.set(k, []).get(k);
    for (let n = from; n <= to; n++) list.push(n);
  };
  const ordered = segments.filter((s) => s.genOffset < bundle.length && !/\s/.test(bundle[s.genOffset])).sort((a, b) => a.genOffset - b.genOffset);
  ordered.forEach((s, i) => {
    const next = ordered[i + 1];
    const to = next && next.source === s.source && next.line > s.line ? next.line - 1 : s.line;
    if (counts[s.genOffset] > 0) push(executed, s.source, s.line, to);
    if (!inside[s.genOffset]) push(moduleLevel, s.source, s.line, to);
  });
  const spans = /* @__PURE__ */ new Map();
  const sorted = [...segments].sort((a, b) => a.genOffset - b.genOffset);
  for (const fn of functions) {
    const r = fn.ranges[0];
    if (!r || r.startOffset === 0 && r.endOffset >= bundle.length - 1) continue;
    const within = sorted.filter((s) => s.genOffset >= r.startOffset && s.genOffset < r.endOffset);
    if (!within.length) continue;
    const src = within[0].source;
    const lines = within.filter((s) => s.source === src).map((s) => s.line);
    (spans.get(src) ?? spans.set(src, []).get(src)).push([Math.min(...lines), Math.max(...lines)]);
  }
  const mapped = /* @__PURE__ */ new Map();
  ordered.forEach((s, i) => {
    const next = ordered[i + 1];
    const to = next && next.source === s.source && next.line > s.line ? next.line - 1 : s.line;
    const set = mapped.get(s.source) ?? mapped.set(s.source, /* @__PURE__ */ new Set()).get(s.source);
    for (let n = s.line; n <= to; n++) set.add(n);
  });
  map.sourcesContent?.forEach((content, i) => {
    if (content == null) return;
    const total = content.split("\n").length;
    for (let n = 1; n <= total; n++) if (!mapped.get(i)?.has(n)) push(moduleLevel, i, n);
  });
  const out = {};
  sourcePaths.forEach((file, i) => {
    if (file.includes("node_modules/")) return;
    out[file] = {
      lines: toRanges(executed.get(i) ?? []),
      structure: { moduleLines: toRanges(moduleLevel.get(i) ?? []), functions: dedupeSpans(spans.get(i) ?? []) }
    };
  });
  return out;
}
function sourceMappingURL(script) {
  return /\/\/[#@] sourceMappingURL=(\S+)\s*$/.exec(script)?.[1];
}

// src/recorder.ts
var rel = (root, abs) => path3.relative(root, abs).split(path3.sep).join("/");
var inProject = (file) => file && !file.startsWith("..") && !path3.isAbsolute(file) && !file.includes("node_modules/");
var wholeFile = (root, file) => [[1, readFileSync(path3.join(root, file), "utf8").split("\n").length]];
async function serverCoverage(server) {
  let res;
  try {
    res = await fetch(new URL("/coverage", server), { method: "POST" });
  } catch (e) {
    throw new Error(`No coverage at ${server}. Start the app with: node --import smart-test-selection/node <your server>, and TIA_CONTROL_PORT=${new URL(server).port || 9339} (${e.message})`);
  }
  if (!res.ok) throw new Error(`${server}/coverage answered ${res.status}: is it the smart-test-selection control endpoint?`);
  return await res.json();
}
function collectorCoverage(root, c) {
  const dir = mkdtempSync(path3.join(tmpdir(), "tia-collector-"));
  const out = path3.join(dir, `snapshot.${c.format === "lcov" ? "info" : "xml"}`);
  try {
    execSync(c.snapshot.replaceAll("{out}", JSON.stringify(out)), { cwd: root, stdio: ["ignore", "ignore", "pipe"] });
    if (!existsSync2(out)) throw new Error(`collector "${c.name}" wrote no file to {out}`);
    return readReport(c.format, readFileSync(out, "utf8"), root, c.sourceRoots);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
async function drain(ctx) {
  for (const s of ctx.servers) await serverCoverage(s);
  for (const c of ctx.config.collectors) collectorCoverage(ctx.root, c);
}
function addServer(ctx, out, scripts) {
  for (const s of scripts) {
    const abs = fileURLToPath(s.url);
    const key = rel(ctx.root, abs);
    if (!inProject(key) || !existsSync2(abs)) continue;
    const source = readFileSync(abs, "utf8");
    out.structure[key] = { ...structureOf(source, s.functions), runtime: "server", ...topLevelRan(source, s.functions) ? { loadedDuringTest: true } : {} };
    const lines = executedLines(source, s.functions);
    if (lines.length) out.files[key] = lines;
  }
}
async function loadSourceMap(scriptUrl, source) {
  const ref = sourceMappingURL(source);
  if (!ref) return void 0;
  if (ref.startsWith("data:")) {
    const comma = ref.indexOf(",");
    const data = ref.slice(comma + 1);
    return JSON.parse(ref.slice(0, comma).endsWith(";base64") ? Buffer.from(data, "base64").toString("utf8") : decodeURIComponent(data));
  }
  const res = await fetch(new URL(ref, scriptUrl));
  return res.ok ? await res.json() : void 0;
}
function mapLocation(ctx, scriptUrl, source) {
  const ref = sourceMappingURL(source);
  const mapUrl = ref && !ref.startsWith("data:") ? new URL(ref, scriptUrl) : new URL(scriptUrl);
  return fileForUrl(ctx.config.serve, mapUrl.pathname) ?? `${fileForUrl(ctx.config.serve, new URL(scriptUrl).pathname) ?? "unknown"}.map`;
}
var FILE_TYPES = /* @__PURE__ */ new Set(["document", "script", "stylesheet", "image", "font", "media", "manifest", "texttrack"]);
function trackContexts(browser, first, mainPage, onResponse) {
  const contexts = /* @__PURE__ */ new Set();
  const watch = (c) => {
    if (contexts.has(c)) return;
    contexts.add(c);
    c.on("response", (r) => {
      if (!FILE_TYPES.has(r.request().resourceType())) return;
      let fromMainPage = false;
      try {
        fromMainPage = r.frame().page() === mainPage;
      } catch {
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
async function recordTest(ctx, browser, page, baseURL, testInfo, run) {
  const origin = baseURL ? new URL(baseURL).origin : void 0;
  const sameOrigin = (u) => !origin || u.origin === origin;
  const loaded = /* @__PURE__ */ new Set();
  const loadedElsewhere = /* @__PURE__ */ new Set();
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
  const out = { files: {}, structure: {}, unmapped: /* @__PURE__ */ new Set() };
  for (const s of ctx.servers) addServer(ctx, out, await serverCoverage(s));
  for (const c of ctx.config.collectors) Object.assign(out.files, collectorCoverage(ctx.root, c));
  const covered = /* @__PURE__ */ new Set();
  const bundled = /* @__PURE__ */ new Set();
  for (const entry of await page.coverage.stopJSCoverage()) {
    const u = new URL(entry.url);
    if (!/^https?:$/.test(u.protocol) || !sameOrigin(u) || !entry.source) continue;
    covered.add(u.href);
    const map = await loadSourceMap(entry.url, entry.source);
    if (map) {
      for (const [file3, m] of Object.entries(mapBundleCoverage(entry.source, entry.functions, map, mapLocation(ctx, entry.url, entry.source)))) {
        if (!inProject(file3) || !existsSync2(path3.join(ctx.root, file3))) continue;
        out.structure[file3] = m.structure;
        if (m.lines.length) out.files[file3] = m.lines;
        else bundled.add(file3);
      }
      continue;
    }
    const file2 = fileForUrl(ctx.config.serve, u.pathname);
    if (!file2 || !existsSync2(path3.join(ctx.root, file2))) {
      out.unmapped.add(u.pathname);
      continue;
    }
    out.structure[file2] = structureOf(entry.source, entry.functions);
    const lines = executedLines(entry.source, entry.functions);
    if (lines.length) out.files[file2] = lines;
  }
  for (const entry of await page.coverage.stopCSSCoverage()) {
    const u = new URL(entry.url);
    if (!/^https?:$/.test(u.protocol) || !sameOrigin(u) || !entry.text) continue;
    const file2 = fileForUrl(ctx.config.serve, u.pathname);
    if (!file2 || !existsSync2(path3.join(ctx.root, file2))) {
      out.unmapped.add(u.pathname);
      continue;
    }
    const lines = cssUsedLines(entry.text, entry.ranges);
    if (lines.length) out.files[file2] = lines;
  }
  const assets = new Set(bundled);
  for (const href of loaded) {
    const u = new URL(href);
    if (u.pathname.endsWith(".map")) continue;
    const isScript = /\.m?js$/.test(u.pathname);
    if (isScript && covered.has(href) && !loadedElsewhere.has(href)) continue;
    if (isScript) {
      const source = await (await fetch(href)).text().catch(() => "");
      const map = source ? await loadSourceMap(href, source).catch(() => void 0) : void 0;
      if (map) {
        for (const src of Object.keys(mapBundleCoverage(source, [], map, mapLocation(ctx, href, source)))) {
          if (inProject(src) && existsSync2(path3.join(ctx.root, src))) out.files[src] = wholeFile(ctx.root, src);
        }
        continue;
      }
    }
    const file2 = fileForUrl(ctx.config.serve, u.pathname);
    if (!file2 || !existsSync2(path3.join(ctx.root, file2))) {
      out.unmapped.add(u.pathname);
      continue;
    }
    if (isScript) out.files[file2] = wholeFile(ctx.root, file2);
    else assets.add(file2);
  }
  const file = rel(ctx.root, testInfo.file);
  const titles = testInfo.titlePath.slice(1);
  const id = `${file} > ${titles.join(" > ")}`;
  const fragment = {
    version: MAP_VERSION,
    id,
    title: titles.join(" > "),
    file,
    line: testInfo.line,
    files: out.files,
    assets: [...assets].sort(),
    structure: out.structure,
    unmapped: [...out.unmapped].sort()
  };
  const name = `${createHash("sha1").update(id).digest("hex").slice(0, 12)}.${testInfo.repeatEachIndex}`;
  writeJson(path3.join(ctx.root, FRAGMENTS_DIR, `${name}.json`), fragment);
}

// src/playwright.ts
import { expect } from "@playwright/test";
var RECORDING = () => process.env.TIA_RECORD === "1";
function withTia(t) {
  return t.extend({
    tiaServers: [async ({}, use) => use(loadConfig(path4.resolve(".tia.json")).servers), { scope: "worker", option: true }],
    tiaContext: [
      async ({ tiaServers }, use, workerInfo) => {
        const config = loadConfig(path4.resolve(".tia.json"));
        const ctx = { root: process.cwd(), config, servers: tiaServers };
        const shared = tiaServers.length && tiaServers.join() === config.servers.join() || config.collectors.length > 0;
        if (RECORDING() && shared && workerInfo.config.workers > 1) {
          throw new Error(
            `smart-test-selection: recording with ${workerInfo.config.workers} workers, but the coverage servers in .tia.json are shared by all of them. Record with one worker: "recordArgs": ["--workers=1"] in .tia.json (normal runs stay parallel), or start one app per worker and set tiaServers.`
          );
        }
        if (RECORDING()) await drain(ctx);
        await use(ctx);
      },
      { scope: "worker" }
    ],
    tiaRecord: [
      async ({ browser, page, baseURL, tiaContext }, use, testInfo) => {
        if (!RECORDING()) return use();
        await recordTest(tiaContext, browser, page, baseURL, testInfo, () => use());
      },
      { auto: true }
    ]
  });
}
var test = withTia(base);
export {
  expect,
  test,
  withTia
};
