// src/config.ts
import { existsSync, readFileSync } from "node:fs";
var DEFAULT_CONFIG = {
  testDir: "e2e",
  testMatch: "\\.spec\\.[jt]s$",
  runAll: [],
  ignore: ["**/*.md", "docs/**"],
  serve: [],
  servers: [],
  collectors: [],
  recordArgs: []
};
var isStringList = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
function loadConfig(file = ".tia.json") {
  if (!existsSync(file)) return DEFAULT_CONFIG;
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
  for (const key of ["runAll", "ignore", "servers", "recordArgs"]) {
    if (raw[key] !== void 0 && !isStringList(raw[key])) throw new Error(`${file}: "${key}" must be a list of strings`);
  }
  for (const key of ["testDir", "testMatch"]) {
    if (raw[key] !== void 0 && typeof raw[key] !== "string") throw new Error(`${file}: "${key}" must be a string`);
  }
  if (raw.serve !== void 0 && !(Array.isArray(raw.serve) && raw.serve.every((s) => typeof s?.url === "string" && typeof s?.dir === "string"))) {
    throw new Error(`${file}: "serve" must be a list of { "url": "/prefix/", "dir": "folder/" }`);
  }
  if (raw.collectors !== void 0 && !(Array.isArray(raw.collectors) && raw.collectors.every((c) => typeof c?.name === "string" && typeof c?.snapshot === "string" && ["lcov", "cobertura", "jacoco"].includes(c?.format)))) {
    throw new Error(`${file}: every collector needs "name", "snapshot" (a command with {out}) and "format" (lcov, cobertura or jacoco)`);
  }
  return { ...DEFAULT_CONFIG, ...raw };
}
function fileForUrl(serve, urlPath) {
  const m = [...serve].sort((a, b) => b.url.length - a.url.length).find((s) => urlPath.startsWith(s.url));
  if (!m) return void 0;
  let rest = urlPath.slice(m.url.length);
  try {
    rest = decodeURIComponent(rest);
  } catch {
  }
  if (rest === "" || rest.endsWith("/")) rest += m.index ?? "index.html";
  const dir = m.dir.replace(/\/+$/, "");
  return dir ? `${dir}/${rest}` : rest;
}

// src/coverage.ts
function topLevelRan(source, functions) {
  return functions.some((f) => isTopLevel(f, source.length) && f.ranges[0].count > 0);
}
function lineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}
function lineOf(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = lo + hi + 1 >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}
var isTopLevel = (fn, length) => fn.ranges.length > 0 && fn.ranges[0].startOffset === 0 && fn.ranges[0].endOffset >= length - 1;
function charCounts(source, functions) {
  const counts = new Int32Array(source.length).fill(-1);
  for (const fn of functions) {
    for (const r of fn.ranges) counts.fill(r.count, Math.max(0, r.startOffset), Math.min(r.endOffset, source.length));
  }
  return counts;
}
function insideFunction(source, functions) {
  const inside = new Uint8Array(source.length);
  for (const fn of functions) {
    if (isTopLevel(fn, source.length) || !fn.ranges.length) continue;
    const r = fn.ranges[0];
    inside.fill(1, Math.max(0, r.startOffset), Math.min(r.endOffset, source.length));
  }
  return inside;
}
function executedLines(source, functions) {
  const counts = charCounts(source, functions);
  const starts = lineStarts(source);
  const lines = [];
  for (let line = 0; line < starts.length; line++) {
    const to = line + 1 < starts.length ? starts[line + 1] : source.length;
    for (let i = starts[line]; i < to; i++) {
      if (counts[i] > 0 && !/\s/.test(source[i])) {
        lines.push(line + 1);
        break;
      }
    }
  }
  return toRanges(lines);
}
function structureOf(source, functions) {
  const inside = insideFunction(source, functions);
  const starts = lineStarts(source);
  const moduleLines = [];
  for (let line = 0; line < starts.length; line++) {
    const to = line + 1 < starts.length ? starts[line + 1] : source.length;
    for (let i = starts[line]; i < to; i++) {
      if (!inside[i] && !/\s/.test(source[i])) {
        moduleLines.push(line + 1);
        break;
      }
    }
  }
  const fns = functions.filter((f) => f.ranges.length && !isTopLevel(f, source.length)).map((f) => [lineOf(starts, f.ranges[0].startOffset), lineOf(starts, Math.max(f.ranges[0].startOffset, f.ranges[0].endOffset - 1))]);
  return { moduleLines: toRanges(moduleLines), functions: dedupeSpans(fns) };
}
function cssUsedLines(text, ranges) {
  const starts = lineStarts(text);
  const lines = [];
  for (const r of ranges) for (let n = lineOf(starts, r.start); n <= lineOf(starts, Math.max(r.start, r.end - 1)); n++) lines.push(n);
  return toRanges(lines);
}
function dedupeSpans(spans) {
  const seen = /* @__PURE__ */ new Set();
  return spans.filter(([s, e]) => !seen.has(`${s}:${e}`) && seen.add(`${s}:${e}`)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
function mergeStructure(a, b) {
  if (!a) return b;
  const inA = (n) => a.moduleLines.some(([s, e]) => n >= s && n <= e);
  const common = [];
  for (const [s, e] of b.moduleLines) for (let n = s; n <= e; n++) if (inA(n)) common.push(n);
  const runtime = a.runtime ?? b.runtime;
  const lazy = a.loadedDuringTest || b.loadedDuringTest;
  return { moduleLines: toRanges(common), functions: dedupeSpans([...a.functions, ...b.functions]), ...runtime ? { runtime } : {}, ...lazy ? { loadedDuringTest: true } : {} };
}
function toRanges(lines) {
  const sorted = [...new Set(lines)].sort((a, b) => a - b);
  const out = [];
  for (const n of sorted) {
    const last = out[out.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out;
}
function mergeRanges(a, b) {
  const lines = [];
  for (const [s, e] of [...a, ...b]) for (let n = s; n <= e; n++) lines.push(n);
  return toRanges(lines);
}
function intersects(ranges, lines) {
  return lines.filter((n) => ranges.some(([s, e]) => n >= s && n <= e));
}
function insertionInsideFunction(structure, after) {
  return !!structure?.functions.some(([s, e]) => s <= after && e >= after + 1);
}

// src/diff.ts
import { execFileSync } from "node:child_process";
import { existsSync as existsSync2 } from "node:fs";
import path from "node:path";
function parses(file) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
function braceShape(lines, css) {
  let depth = 0;
  let low = 0;
  for (const line of lines) {
    for (const c of codeOf(line, css).replace(/(['"`])(?:\\.|(?!\1).)*\1/g, "")) {
      if (c === "{") depth++;
      else if (c === "}") low = Math.min(low, --depth);
    }
  }
  return { end: depth, low };
}
function restructures(removed, added, css) {
  const a = braceShape(removed, css);
  const b = braceShape(added, css);
  return a.end !== b.end || a.low !== b.low;
}
var CODE = /\.(m?[jt]sx?|cjs|css)$/;
function codeOf(line, css) {
  let out = "";
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      out += c;
      if (c === "\\") out += line[++i] ?? "";
      else if (c === quote) quote = "";
      continue;
    }
    if (c === "/" && line[i + 1] === "*") {
      const close = line.indexOf("*/", i + 2);
      if (close >= 0) {
        i = close + 1;
        continue;
      }
    }
    if (!css && c === "/" && line[i + 1] === "/") {
      const before = out.trimEnd();
      if (before === "" || /[;{}),\]]$/.test(before) && /\s$/.test(out)) break;
    }
    if (!css && (c === '"' || c === "'" || c === "`")) quote = c;
    out += c;
  }
  return out.trim();
}
function isCosmetic(h, file) {
  if (!CODE.test(file)) return false;
  const css = file.endsWith(".css");
  const strip = (lines) => lines.map((l) => codeOf(l, css)).filter(Boolean);
  const a = strip(h.removed);
  const b = strip(h.added);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
function unquote(p) {
  if (!p.startsWith('"')) return p;
  const bytes = [];
  const body = p.slice(1, -1);
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== "\\") {
      bytes.push(...Buffer.from(c, "utf8"));
      continue;
    }
    const n = body[++i];
    if (/[0-7]/.test(n)) {
      bytes.push(parseInt(body.slice(i, i + 3), 8));
      i += 2;
    } else bytes.push({ n: 10, t: 9, '"': 34, "\\": 92 }[n] ?? n.charCodeAt(0));
  }
  return Buffer.from(bytes).toString("utf8");
}
var stripPrefix = (p) => unquote(p.replace(/\t$/, "")).replace(/^[ab]\//, "");
function parseDiff(diff) {
  const changes = [];
  let current;
  let hunk;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      current = { file: "", status: "modified", baseLines: [], insertions: [], baseText: {}, cosmetic: 0, addedText: [], restructured: false, hunks: [] };
      changes.push(current);
      hunk = void 0;
      const m = /^diff --git (\S+|"[^"]*") (\S+|"[^"]*")$/.exec(line);
      if (m) {
        current.oldFile = stripPrefix(m[1]);
        current.file = stripPrefix(m[2]);
      }
      continue;
    }
    if (!current) continue;
    if (hunk) {
      if (line.startsWith("-")) {
        hunk.removed.push(line.slice(1));
        continue;
      }
      if (line.startsWith("+")) {
        hunk.added.push(line.slice(1));
        continue;
      }
      if (line.startsWith("\\")) continue;
    }
    if (line.startsWith("old mode ")) current.modeOnly = true;
    else if (line.startsWith("Binary files ")) current.modeOnly = false;
    else if (line.startsWith("new file mode")) current.status = "added";
    else if (line.startsWith("deleted file mode")) current.status = "deleted";
    else if (line.startsWith("rename from ")) {
      current.status = "renamed";
      current.oldFile = unquote(line.slice("rename from ".length));
    } else if (line.startsWith("rename to ")) current.file = unquote(line.slice("rename to ".length));
    else if (line.startsWith("--- ") && !line.startsWith("--- /dev/null")) current.oldFile = stripPrefix(line.slice(4));
    else if (line.startsWith("+++ ") && !line.startsWith("+++ /dev/null")) current.file = stripPrefix(line.slice(4));
    else if (line.startsWith("+++ /dev/null")) current.file = current.oldFile ?? current.file;
    else if (line.startsWith("@@")) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!m) continue;
      hunk = { oldStart: Number(m[1]), oldCount: m[2] === void 0 ? 1 : Number(m[2]), removed: [], added: [] };
      current.hunks.push(hunk);
    }
  }
  return changes.map(({ hunks, ...c }) => {
    for (const h of hunks) {
      if (c.status === "modified" || c.status === "renamed") {
        if (isCosmetic(h, c.file)) {
          c.cosmetic++;
          continue;
        }
      }
      c.addedText.push(...h.added);
      const css = c.file.endsWith(".css");
      if (CODE.test(c.file) && restructures(h.removed, h.added, css)) c.restructured = true;
      if (h.oldCount > 0) {
        h.removed.forEach((text, i) => {
          c.baseLines.push(h.oldStart + i);
          c.baseText[h.oldStart + i] = text;
        });
      } else c.insertions.push(h.oldStart);
    }
    if (c.status !== "renamed") delete c.oldFile;
    if (hunks.length || !c.modeOnly) delete c.modeOnly;
    c.baseLines = [...new Set(c.baseLines)].sort((a, b) => a - b);
    c.insertions = [...new Set(c.insertions)].sort((a, b) => a - b);
    return c;
  });
}
var git = (cwd, args) => execFileSync("git", ["-c", "core.quotepath=off", "-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false", ...args], { cwd, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
function changesSince(base, cwd = process.cwd()) {
  const tracked = parseDiff(git(cwd, ["diff", "-U0", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "--find-renames", "--relative", base, "--", "."]));
  const untracked = git(cwd, ["ls-files", "--others", "--exclude-standard", "--", "."]).split("\n").filter(Boolean).map((file) => ({ file, status: "added", baseLines: [], insertions: [], baseText: {}, cosmetic: 0, addedText: [], restructured: false }));
  const all = [...tracked, ...untracked];
  for (const c of all) {
    if (c.status !== "deleted" && /\.(m?js|cjs)$/.test(c.file) && existsSync2(path.join(cwd, c.file)) && !parses(path.join(cwd, c.file))) c.unparseable = true;
  }
  return all;
}
function dirtyFiles(cwd = process.cwd()) {
  return git(cwd, ["status", "--porcelain", "--untracked-files=all", "--", "."]).split("\n").filter(Boolean).map((l) => l.slice(3));
}

// src/map.ts
import { execFileSync as execFileSync2 } from "node:child_process";
import { existsSync as existsSync3, mkdirSync, readFileSync as readFileSync2, readdirSync, writeFileSync } from "node:fs";
import path2 from "node:path";
var MAP_VERSION = 2;
var TIA_DIR = ".tia";
var FRAGMENTS_DIR = path2.join(TIA_DIR, "fragments");
var MAP_FILE = path2.join(TIA_DIR, "map.json");
function writeJson(file, data) {
  mkdirSync(path2.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 1));
}
function readMap(root = process.cwd()) {
  const file = path2.join(root, MAP_FILE);
  if (!existsSync3(file)) throw new Error(`No coverage map at ${MAP_FILE}. Record one first: npm run record`);
  const map = JSON.parse(readFileSync2(file, "utf8"));
  if (map.version !== MAP_VERSION) throw new Error(`${MAP_FILE} is version ${map.version ?? 1}; this tool reads version ${MAP_VERSION}. Record it again: npm run record`);
  return map;
}
function assertCleanTree(root = process.cwd()) {
  const dirty = dirtyFiles(root);
  if (dirty.length) {
    throw new Error(
      `Uncommitted changes: ${dirty.slice(0, 5).join(", ")}${dirty.length > 5 ? ` and ${dirty.length - 5} more` : ""}.
A map describes one commit, so record from a clean working tree (commit or stash first).`
    );
  }
}
function buildMap(root = process.cwd()) {
  assertCleanTree(root);
  const dir = path2.join(root, FRAGMENTS_DIR);
  const names = existsSync3(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")) : [];
  if (!names.length) {
    throw new Error(`Nothing was recorded. Do your tests import { test } from 'smart-test-selection/playwright' (or use withTia)? Check with: npx tia doctor`);
  }
  const tests = /* @__PURE__ */ new Map();
  const structure = {};
  const runs = /* @__PURE__ */ new Set();
  const unmapped = /* @__PURE__ */ new Set();
  for (const name of names) {
    const f = JSON.parse(readFileSync2(path2.join(dir, name), "utf8"));
    if (f.version !== MAP_VERSION) {
      throw new Error(`The recording fixture wrote format ${f.version ?? 1}, this tia reads ${MAP_VERSION}: use the same smart-test-selection version for both (package.json and the action's ref)`);
    }
    runs.add(name.split(".")[1] ?? "0");
    for (const u of f.unmapped ?? []) unmapped.add(u);
    for (const [file, s] of Object.entries(f.structure)) structure[file] = mergeStructure(structure[file], s);
    const t = tests.get(f.id);
    if (!t) tests.set(f.id, { id: f.id, title: f.title, file: f.file, line: f.line, files: f.files, assets: f.assets });
    else {
      for (const [file, lines] of Object.entries(f.files)) t.files[file] = mergeRanges(t.files[file] ?? [], lines);
      t.assets = [.../* @__PURE__ */ new Set([...t.assets, ...f.assets])].sort();
    }
  }
  const commit = execFileSync2("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const map = {
    version: MAP_VERSION,
    commit,
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    recordings: runs.size,
    bundle: process.env.BUNDLE === "1",
    tests: [...tests.values()].sort((a, b) => a.id.localeCompare(b.id)),
    structure,
    config: loadConfig(path2.join(root, ".tia.json")),
    unmapped: [...unmapped].sort()
  };
  writeJson(path2.join(root, MAP_FILE), map);
  return map;
}
function linesCoveredInFile(map, file) {
  return map.tests.reduce((acc, t) => t.files[file] ? mergeRanges(acc, t.files[file]) : acc, []);
}

export {
  DEFAULT_CONFIG,
  loadConfig,
  fileForUrl,
  topLevelRan,
  lineStarts,
  charCounts,
  insideFunction,
  executedLines,
  structureOf,
  cssUsedLines,
  dedupeSpans,
  toRanges,
  intersects,
  insertionInsideFunction,
  parseDiff,
  changesSince,
  dirtyFiles,
  MAP_VERSION,
  FRAGMENTS_DIR,
  MAP_FILE,
  writeJson,
  readMap,
  assertCleanTree,
  buildMap,
  linesCoveredInFile
};
