import {
  DEFAULT_CONFIG,
  insertionInsideFunction,
  intersects
} from "./chunk-4MVQ542Z.js";

// src/proc.ts
import { spawnSync } from "node:child_process";
var WINDOWS = process.platform === "win32";
var quote = (a) => /^[\w./:=@,+-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`;
function npx(args, options = {}) {
  const opts = { ...options, encoding: "utf8" };
  return WINDOWS ? spawnSync(["npx", ...args].map(quote).join(" "), { ...opts, shell: true }) : spawnSync("npx", args, opts);
}

// src/report.ts
function outcome(t) {
  if (t.status) return t.status === "unexpected" ? "failed" : t.status === "flaky" ? "flaky" : "ok";
  const bad = (r) => r.status !== "passed" && r.status !== "skipped";
  if (!t.results.some(bad)) return "ok";
  return bad(t.results[t.results.length - 1]) ? "failed" : "flaky";
}
function specsWhere(report, testDir, keep) {
  const keys = [];
  const walk = (s) => {
    for (const spec of s.specs ?? []) {
      if (keep(spec.tests.map(outcome))) keys.push(`${testDir}/${spec.file}:${spec.line}`);
    }
    (s.suites ?? []).forEach(walk);
  };
  report.suites.forEach(walk);
  return keys;
}
function failingTests(report, testDir = "e2e") {
  return specsWhere(report, testDir, (o) => o.includes("failed"));
}
function flakyTests(report, testDir = "e2e") {
  return specsWhere(report, testDir, (o) => o.includes("flaky") && !o.includes("failed"));
}

// src/select.ts
var BUILTIN_RUN_ALL = [".tia.json", "package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "npm-shrinkwrap.json", "playwright.config.*"];
function globToRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
      i += glob[i + 2] === "/" ? 2 : 1;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}
var matchesAny = (file, globs) => globs.some((g) => globToRegex(g).test(file));
var plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
var lineWord = (lines) => lines.length === 1 ? "line" : "lines";
var fmtLines = (lines) => {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let j = i;
    while (j + 1 < lines.length && lines[j + 1] === lines[j] + 1) j++;
    out.push(i === j ? `${lines[i]}` : `${lines[i]}-${lines[j]}`);
    i = j;
  }
  return out.join(", ");
};
function selectTests(changes, map, config = map.config ?? DEFAULT_CONFIG) {
  const picked = /* @__PURE__ */ new Map();
  const specFiles = /* @__PURE__ */ new Set();
  const runAllBecause = [];
  const notes = [];
  const runAll = [...BUILTIN_RUN_ALL, ...config.runAll];
  const isSpec = (f) => f.startsWith(`${config.testDir}/`) && new RegExp(config.testMatch).test(f);
  const pick = (t, why) => {
    const entry = picked.get(t.id) ?? { test: t, why: [] };
    if (!entry.why.includes(why)) entry.why.push(why);
    picked.set(t.id, entry);
  };
  for (const c of changes) {
    const file = c.oldFile ?? c.file;
    const paths = c.oldFile ? [c.oldFile, c.file] : [c.file];
    const label = c.status === "renamed" ? `${c.oldFile} -> ${c.file}` : c.file;
    if (paths.some((p) => matchesAny(p, runAll))) {
      runAllBecause.push(`${label} is on the run-all list`);
      continue;
    }
    if (paths.every((p) => matchesAny(p, config.ignore))) {
      notes.push(`${label}: ignored`);
      continue;
    }
    if (paths.some(isSpec)) {
      if (c.status === "deleted") notes.push(`${label}: spec file deleted, nothing to run`);
      else {
        specFiles.add(c.file);
        notes.push(`${label}: spec file ${c.status}, run the whole file`);
      }
      continue;
    }
    if (paths.some((p) => p.startsWith(`${config.testDir}/`))) {
      runAllBecause.push(`${label} is shared test code (fixtures/helpers)`);
      continue;
    }
    if (c.unparseable) {
      runAllBecause.push(`${label} doesn't parse any more (a syntax error breaks everything that loads it)`);
      continue;
    }
    if (c.status === "modified" && !c.baseLines.length && !c.insertions.length && (c.cosmetic || c.modeOnly)) {
      notes.push(c.cosmetic ? `${label}: only comments, blank lines or indentation changed` : `${label}: no content change (file mode only)`);
      continue;
    }
    const users = map.tests.filter((t) => t.files[file]);
    const loaders = map.tests.filter((t) => t.files[file] || t.assets.includes(file));
    if (users.length && c.status === "added") {
      runAllBecause.push(`${label} is new`);
      continue;
    }
    if (/\.(m?[jt]sx?|cjs)$/.test(file) && (c.status === "deleted" || c.status === "renamed")) {
      runAllBecause.push(`${label}: a code file was ${c.status}, so anything that imports it may break`);
      continue;
    }
    if (loaders.length && (c.status === "deleted" || c.status === "renamed")) {
      for (const t of loaders) pick(t, `used ${file}, which was ${c.status}`);
      notes.push(`${label}: ${c.status}, ${plural(loaders.length, "test")} used it`);
      continue;
    }
    if (users.length && file.endsWith(".css")) {
      const declaration = /^\s*(?:[\w-]+\s*:[^{}]*;?|\/\*.*\*\/)?\s*$/;
      const newRules = c.restructured || c.addedText.some((l) => !declaration.test(l));
      const structural = c.baseLines.filter((n) => !declaration.test(c.baseText[n] ?? "{") || !users.some((t) => intersects(t.files[file], [n]).length));
      const looseInsert = c.insertions.filter((n) => !users.some((t) => intersects(t.files[file], [n, n + 1]).length === 2));
      if (newRules || structural.length || looseInsert.length) {
        for (const t of loaders) pick(t, `${file} changed a selector, a brace or an unused rule${structural.length || looseInsert.length ? ` (line ${fmtLines([...structural, ...looseInsert])})` : ""}, which may match anything`);
        notes.push(`${label}: rule structure changed, ${plural(loaders.length, "test")} load it`);
      } else {
        let hits = 0;
        for (const t of users) {
          const hit = [...intersects(t.files[file], c.baseLines), ...c.insertions.filter((n) => intersects(t.files[file], [n, n + 1]).length === 2)];
          if (hit.length) {
            pick(t, `${file} ${lineWord(hit)} ${fmtLines(hit)} changed, in a rule this test used`);
            hits++;
          }
        }
        notes.push(`${label}: declarations changed in rules used by ${plural(hits, "test")}`);
      }
      continue;
    }
    if (users.length) {
      const structure = map.structure[file];
      const moduleLines = !structure || c.restructured ? c.baseLines : intersects(structure.moduleLines, c.baseLines);
      const moduleInserts = c.insertions.filter((n) => c.restructured || !insertionInsideFunction(structure, n));
      const lazy = structure?.runtime === "server" && !!structure.loadedDuringTest;
      if ((moduleLines.length || moduleInserts.length) && lazy) {
        runAllBecause.push(`${label}: module-level change in a server module that is loaded lazily, during tests, so any later test may depend on it`);
        continue;
      }
      if (moduleLines.length || moduleInserts.length) {
        const where = [...moduleLines.map((n) => `line ${n}`), ...moduleInserts.map((n) => `new code after line ${n}`)].join(", ");
        for (const t of loaders) pick(t, `${file} changed at module level (${where}), which runs for everything that loads the file`);
        notes.push(`${label}: module-level change, ${plural(loaders.length, "test")} load the file`);
        continue;
      }
      const lines = [.../* @__PURE__ */ new Set([...c.baseLines, ...c.insertions.flatMap((n) => [n, n + 1])])].sort((a, b) => a - b);
      let hits = 0;
      for (const t of users) {
        const hit = intersects(t.files[file], lines);
        if (hit.length) {
          pick(t, `${file} ${lineWord(hit)} ${fmtLines(hit)} changed, and this test ran ${hit.length === 1 ? "it" : "them"}`);
          hits++;
        }
      }
      notes.push(
        hits > 0 ? `${label}: ${lineWord(lines)} ${fmtLines(lines)} changed, run by ${plural(hits, "test")}` : `${label}: ${lineWord(lines)} ${fmtLines(lines)} changed, but no test runs ${lines.length === 1 ? "it" : "them"} (untested or dead code)`
      );
      continue;
    }
    if (loaders.length) {
      for (const t of loaders) pick(t, `loads ${file}, which changed`);
      notes.push(`${label}: asset loaded by ${plural(loaders.length, "test")}`);
      continue;
    }
    runAllBecause.push(
      c.status === "added" ? `${label} is new and no test is known to use it` : `${label} changed but no recorded test touched it, so its impact is unknown`
    );
  }
  const totalTests = map.tests.length;
  if (runAllBecause.length > 0) return { mode: "all", runAllBecause, tests: [], specFiles: [], notes, totalTests };
  const tests = [...picked.values()].filter((p) => !specFiles.has(p.test.file)).sort((a, b) => a.test.id.localeCompare(b.test.id));
  const mode = tests.length || specFiles.size ? "some" : "none";
  return { mode, runAllBecause, tests, specFiles: [...specFiles].sort(), notes, totalTests };
}
function playwrightArgs(sel) {
  if (sel.mode !== "some") return [];
  return [...sel.specFiles, ...sel.tests.map((t) => `${t.test.file}:${t.test.line}`)];
}
function selectedKeys(sel, map) {
  const key = (t) => `${t.file}:${t.line}`;
  if (sel.mode === "all") return new Set(map.tests.map(key));
  return /* @__PURE__ */ new Set([...sel.tests.map((t) => key(t.test)), ...map.tests.filter((t) => sel.specFiles.includes(t.file)).map(key)]);
}

export {
  npx,
  failingTests,
  flakyTests,
  BUILTIN_RUN_ALL,
  selectTests,
  playwrightArgs,
  selectedKeys
};
