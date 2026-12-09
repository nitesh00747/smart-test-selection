#!/usr/bin/env node
import {
  failingTests,
  flakyTests,
  npx,
  playwrightArgs,
  selectTests,
  selectedKeys
} from "./chunks/chunk-LP772WCM.js";
import {
  FRAGMENTS_DIR,
  MAP_FILE,
  MAP_VERSION,
  assertCleanTree,
  buildMap,
  changesSince,
  dirtyFiles,
  intersects,
  linesCoveredInFile,
  loadConfig,
  readMap
} from "./chunks/chunk-4MVQ542Z.js";

// src/cli.ts
import { existsSync as existsSync3, readFileSync as readFileSync3, rmSync } from "node:fs";

// src/doctor.ts
import { execFileSync } from "node:child_process";
import { existsSync as existsSync2, readFileSync as readFileSync2, readdirSync as readdirSync2, statSync } from "node:fs";
import { createRequire } from "node:module";
import path2 from "node:path";

// src/init.ts
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
var has = (args, f) => args.includes(`--${f}`);
var value = (args, f) => {
  const i = args.indexOf(`--${f}`);
  return i >= 0 ? args[i + 1] : void 0;
};
function detectTestDir(root = ".") {
  for (const name of ["playwright.config.ts", "playwright.config.js", "playwright.config.mjs", "playwright.config.cjs"]) {
    const file = path.join(root, name);
    if (!existsSync(file)) continue;
    const m = /testDir\s*:\s*['"`]([^'"`]+)['"`]/.exec(readFileSync(file, "utf8"));
    if (m) return m[1].replace(/^\.\//, "").replace(/\/+$/, "");
  }
  return ["tests", "e2e", "test"].find((d) => existsSync(path.join(root, d))) ?? "tests";
}
function parseServe(text) {
  return text.split(",").map((s) => s.trim()).filter(Boolean).map((pair) => {
    const [url, dir] = pair.split("=");
    if (!url?.startsWith("/") || dir === void 0) throw new Error(`"${pair}" should look like /url-prefix/=folder/`);
    return { url, dir };
  });
}
var WORKFLOW = `# Smart test selection: main records which code each test runs; pull requests run only the tests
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
async function init(args, root = ".") {
  const configFile = path.join(root, ".tia.json");
  if (existsSync(configFile) && !has(args, "force")) {
    console.log(".tia.json already exists. Run `tia doctor` to check it, or `tia init --force` to start over.");
    return;
  }
  const interactive = process.stdin.isTTY && !has(args, "yes");
  const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : void 0;
  const ask = async (q, def) => rl ? (await rl.question(`${q} [${def}]: `)).trim() || def : def;
  try {
    const testDir = value(args, "test-dir") ?? await ask("Folder with your Playwright tests", detectTestDir(root));
    const guessServe = ["public", "static", "web", "dist"].find((d) => existsSync(path.join(root, d)));
    const serve = parseServe(value(args, "serve") ?? (await ask('Where is your browser code served from? /url-prefix/=folder/ (comma-separated, "-" to skip)', guessServe ? `/=${guessServe}/` : "-")).replace(/^-$/, ""));
    const nodeServer = has(args, "node-server") || interactive && /^y/i.test(await ask("Is your app server a Node app? (y/n)", "y"));
    const workflow = has(args, "workflow") || interactive && /^y/i.test(await ask("Write a GitHub Actions workflow? (y/n)", "y"));
    const config = {
      testDir,
      serve,
      servers: nodeServer ? ["http://127.0.0.1:9339"] : [],
      // one shared app server can only tell tests apart if they run one at a time while recording
      recordArgs: nodeServer ? ["--workers=1"] : [],
      runAll: [],
      ignore: ["**/*.md", "docs/**"]
    };
    writeFileSync(configFile, JSON.stringify(config, null, 2) + "\n");
    console.log("\n\u2705 wrote .tia.json");
    const gitignore = path.join(root, ".gitignore");
    if (!existsSync(gitignore) || !/^\.tia\/?$/m.test(readFileSync(gitignore, "utf8"))) {
      appendFileSync(gitignore, `${existsSync(gitignore) && !readFileSync(gitignore, "utf8").endsWith("\n") ? "\n" : ""}.tia/
`);
      console.log("\u2705 added .tia/ to .gitignore");
    }
    if (workflow) {
      const wf = path.join(root, ".github", "workflows", "tia.yml");
      if (existsSync(wf)) console.log("\u26A0\uFE0F  .github/workflows/tia.yml exists, left as it is");
      else {
        mkdirSync(path.dirname(wf), { recursive: true });
        writeFileSync(wf, WORKFLOW);
        console.log("\u2705 wrote .github/workflows/tia.yml");
      }
    }
    const specs = existsSync(path.join(root, testDir)) ? readdirSync(path.join(root, testDir)).filter((f) => /\.spec\.[jt]s$/.test(f)) : [];
    console.log(`
Two changes left:

  1. In your tests (or your fixtures file), import test from the package:
       import { test, expect } from 'smart-test-selection/playwright';
     Already extending test? Wrap it:  export const test = withTia(base.extend({ ... }));
     ${specs.length ? `(${specs.length} spec file(s) in ${testDir}/)` : ""}
${nodeServer ? `
  2. Start your app server with the coverage hook (it does nothing unless recording):
       node --import smart-test-selection/node server.js
     e.g. in playwright.config webServer.command, with TIA_CONTROL_PORT=9339 in its env.
` : `
  2. Your server isn't Node: add a "collectors" entry for its coverage tool (JaCoCo, Coverlet...),
     see docs/ADOPT.md, or skip it and select on browser code only.
`}
Then:  npx tia doctor   ->   git commit   ->   npx tia record   ->   change code   ->   npx tia run`);
  } finally {
    rl?.close();
  }
}

// src/doctor.ts
var ICON = { ok: "\u2705", warn: "\u26A0\uFE0F ", fail: "\u274C" };
function filesUnder(dir, depth = 4) {
  if (depth < 0 || !existsSync2(dir)) return [];
  return readdirSync2(dir).flatMap((name) => {
    if (name === "node_modules" || name.startsWith(".")) return [];
    const p = path2.join(dir, name);
    return statSync(p).isDirectory() ? filesUnder(p, depth - 1) : [p];
  });
}
var git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
function doctor(root = ".") {
  const results = [];
  const check = (level, what, fix) => results.push([level, what, fix]);
  const major = Number(process.versions.node.split(".")[0]);
  check(major >= 22 ? "ok" : "fail", `Node ${process.versions.node}`, major >= 22 ? void 0 : "Use Node 22 or newer");
  let inGit = true;
  try {
    git(["rev-parse", "--is-inside-work-tree"]);
    check("ok", "git repository");
  } catch {
    inGit = false;
    check("fail", "not a git repository", "Selection compares with a commit: run this inside your repo");
  }
  let config;
  if (!existsSync2(path2.join(root, ".tia.json"))) check("warn", "no .tia.json (using defaults)", "Run `npx tia init`");
  try {
    config = loadConfig(path2.join(root, ".tia.json"));
    if (existsSync2(path2.join(root, ".tia.json"))) check("ok", ".tia.json is valid");
  } catch (e) {
    check("fail", e.message, "Fix .tia.json (or `npx tia init --force`)");
  }
  if (config) {
    const testDir = path2.join(root, config.testDir);
    const specs = filesUnder(testDir).filter((f) => new RegExp(config.testMatch).test(f));
    check(specs.length ? "ok" : "fail", `${specs.length} spec file(s) in ${config.testDir}/`, specs.length ? void 0 : `Set "testDir" (and "testMatch") in .tia.json to where your specs are`);
    const pwDir = detectTestDir(root);
    if (pwDir !== config.testDir.replace(/^\.\//, "").replace(/\/+$/, "")) {
      check("warn", `playwright.config uses testDir "${pwDir}", .tia.json says "${config.testDir}"`, "Make them the same: selection and audits name tests by their path in that folder");
    }
    try {
      createRequire(path2.resolve(root, "package.json")).resolve("@playwright/test");
      check("ok", "@playwright/test installed");
    } catch {
      check("fail", "@playwright/test not found", "npm i -D @playwright/test");
    }
    const usesFixture = filesUnder(testDir).some((f) => /\.[jt]s$/.test(f) && /smart-test-selection\/playwright|withTia\(/.test(readFileSync2(f, "utf8")));
    check(
      usesFixture ? "ok" : "fail",
      usesFixture ? "tests use the recording fixture" : "no test imports the recording fixture",
      usesFixture ? void 0 : "In your specs or fixtures file: import { test, expect } from 'smart-test-selection/playwright'"
    );
    if (!config.serve.length) check("warn", 'no "serve" mappings: browser code will not be mapped to files', 'Add e.g. "serve": [{ "url": "/", "dir": "public/" }] to .tia.json');
    for (const s of config.serve) {
      const ok = existsSync2(path2.join(root, s.dir));
      check(ok ? "ok" : "warn", `serve ${s.url} -> ${s.dir}${ok ? "" : " (folder not found)"}`, ok ? void 0 : "Fix the folder, or build the front end first if it is a build output");
    }
    const places = [
      path2.join(root, "package.json"),
      ...["playwright.config.ts", "playwright.config.js", "playwright.config.mjs"].map((f) => path2.join(root, f)),
      ...filesUnder(testDir)
    ].filter((f) => existsSync2(f) && statSync(f).isFile());
    const hooked = places.some((f) => /smart-test-selection\/node/.test(readFileSync2(f, "utf8")));
    if (hooked) check("ok", `server coverage hook found (--import smart-test-selection/node)${config.servers.length ? "" : ", control URLs given by a fixture (tiaServers)"}`);
    else if (config.servers.length) {
      check("warn", '"servers" is set, but no start command with --import smart-test-selection/node was found', "Start the app with: node --import smart-test-selection/node <server> (TIA_CONTROL_PORT=9339)");
    } else if (!config.collectors.length) {
      check("warn", "no server coverage: only browser code will select tests", 'Node: add "servers" (see `tia init`). Java/.NET: add a "collectors" entry (docs/ADOPT.md)');
    }
    for (const c of config.collectors) check("ok", `collector "${c.name}" (${c.format})`);
    let ignored = false;
    if (inGit) {
      try {
        git(["check-ignore", "-q", path2.join(root, ".tia", "map.json")]);
        ignored = true;
      } catch {
      }
    }
    check(ignored ? "ok" : "warn", ignored ? ".tia/ is git-ignored" : ".tia/ is not git-ignored", ignored ? void 0 : "Add .tia/ to .gitignore (the map is a build output)");
  }
  const mapFile = path2.join(root, MAP_FILE);
  if (!existsSync2(mapFile)) check("warn", "no coverage map yet: every run selects all tests", "Commit, then `npx tia record`");
  else {
    const map = JSON.parse(readFileSync2(mapFile, "utf8"));
    if (map.version !== MAP_VERSION) check("fail", `map is version ${map.version}, this tool reads ${MAP_VERSION}`, "npx tia record");
    else {
      check(map.tests.length ? "ok" : "fail", `map: ${map.tests.length} tests, commit ${map.commit.slice(0, 12)}`, map.tests.length ? void 0 : "No test was recorded: check the fixture import above");
      if (inGit) {
        try {
          const behind = Number(git(["rev-list", "--count", `${map.commit}..HEAD`]));
          check(behind > 50 ? "warn" : "ok", `map is ${behind} commit(s) behind HEAD`, behind > 50 ? "Record more often (every merge to main) so selections stay small" : void 0);
        } catch {
          check("fail", `map commit ${map.commit.slice(0, 12)} is not in this checkout`, "Fetch full history (fetch-depth: 0), or record again");
        }
      }
      const noServerFiles = map.tests.length > 0 && !Object.values(map.structure).some((s) => s.runtime === "server") && config?.servers.length;
      if (noServerFiles) check("warn", 'the map has no server files although "servers" is set', "Was the app started with --import smart-test-selection/node during `tia record`?");
      if (map.unmapped?.length) {
        check("warn", `${map.unmapped.length} URL(s) loaded by the browser aren't mapped to files: ${map.unmapped.slice(0, 5).join(", ")}${map.unmapped.length > 5 ? ", ..." : ""}`, 'Add "serve" entries in .tia.json for their URL prefixes');
      }
    }
  }
  if (inGit) {
    const dirty = dirtyFiles(root);
    if (dirty.length) check("warn", `${dirty.length} uncommitted change(s): \`tia record\` needs a clean tree`, "Commit or stash before recording");
  }
  for (const [level, what, fix] of results) console.log(`${ICON[level]} ${what}${fix ? `
     -> ${fix}` : ""}`);
  const fails = results.filter(([l]) => l === "fail").length;
  const warns = results.filter(([l]) => l === "warn").length;
  console.log(`
${fails ? `${fails} problem(s) to fix` : "Ready"}${warns ? `, ${warns} warning(s)` : ""}.`);
  return fails === 0;
}

// src/cli.ts
var [, , command, ...rest] = process.argv;
var flag = (name) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : void 0;
};
var afterDashes = () => {
  const i = rest.indexOf("--");
  return i >= 0 ? rest.slice(i + 1) : [];
};
var runEverything = (reason, total = 0) => ({ mode: "all", runAllBecause: [reason], tests: [], specFiles: [], notes: [], totalTests: total });
function explainReport(sel, map) {
  const out = map ? [`Changes since ${map.commit.slice(0, 12)} (the commit the coverage map was recorded at):`] : [];
  for (const n of sel.notes) out.push(`  - ${n}`);
  if (sel.mode === "all") {
    out.push("", `Run ALL ${sel.totalTests || ""} tests, because:`.replace("  ", " "));
    for (const r of sel.runAllBecause) out.push(`  - ${r}`);
    return out.join("\n").trim();
  }
  if (sel.mode === "none") {
    out.push("", `No test can be affected. Nothing to run (0 of ${sel.totalTests}).`);
    return out.join("\n");
  }
  out.push("", `Run ${sel.specFiles.length ? `${sel.specFiles.length} spec file(s) + ` : ""}${sel.tests.length} of ${sel.totalTests} tests:`);
  for (const f of sel.specFiles) out.push(`  * ${f} (whole file)`);
  for (const t of sel.tests) {
    out.push(`  * ${t.test.title}  [${t.test.file}:${t.test.line}]`);
    for (const w of t.why) out.push(`      because ${w}`);
  }
  return out.join("\n");
}
function currentSelection() {
  if (!existsSync3(MAP_FILE)) return { sel: runEverything("there is no coverage map yet (it is made by `tia record`, usually on every merge to main)") };
  const map = readMap();
  let changes;
  try {
    changes = changesSince(map.commit);
  } catch (e) {
    const missing = /bad object|unknown revision|bad revision|not a valid/i.test(String(e.stderr ?? e.message));
    return {
      map,
      sel: runEverything(
        missing ? `commit ${map.commit.slice(0, 12)} is not in this checkout (fetch with fetch-depth: 0), so the changes are unknown` : `git diff failed (${e.message.split("\n")[0]}), so the changes are unknown`,
        map.tests.length
      )
    };
  }
  return { map, sel: selectTests(changes, map) };
}
async function main() {
  if (rest.includes("--since")) throw new Error("--since was removed: a map can only be compared with the commit it was recorded at. Record a new map instead (tia record).");
  switch (command) {
    case "init":
      return init(rest);
    case "doctor":
      process.exitCode = doctor() ? 0 : 1;
      return;
    case "record": {
      assertCleanTree();
      const config = loadConfig();
      rmSync(FRAGMENTS_DIR, { recursive: true, force: true });
      const r = npx(["playwright", "test", "--reporter=list,json", ...config.recordArgs, ...afterDashes()], {
        stdio: "inherit",
        env: { ...process.env, TIA_RECORD: "1", PLAYWRIGHT_JSON_OUTPUT_NAME: process.env.PLAYWRIGHT_JSON_OUTPUT_NAME ?? "test-results/results.json" }
      });
      if (r.status !== 0) {
        console.error("tia: the suite failed, so no map was built (a map of a failing run would be incomplete)");
        process.exitCode = r.status ?? 1;
        return;
      }
      const map = buildMap();
      const files = new Set(map.tests.flatMap((t) => Object.keys(t.files)));
      console.log(`Coverage map: ${map.tests.length} tests, ${files.size} files, ${map.recordings} recording(s), commit ${map.commit.slice(0, 12)} -> ${MAP_FILE}`);
      if (!map.tests.length) console.log("No test was recorded: do your specs import `test` from smart-test-selection/playwright? Run `tia doctor`.");
      if (map.unmapped?.length) console.log(`${map.unmapped.length} URL(s) the browser loaded aren't mapped to files (add "serve" entries in .tia.json; \`tia doctor\` lists them).`);
      return;
    }
    case "build-map": {
      const map = buildMap();
      console.log(`Coverage map: ${map.tests.length} tests, commit ${map.commit.slice(0, 12)} -> ${MAP_FILE}`);
      return;
    }
    case "select": {
      const { sel, map } = currentSelection();
      const format = flag("format") ?? "args";
      if (format === "json") console.log(JSON.stringify({ commit: map?.commit, keys: map ? [...selectedKeys(sel, map)] : [], ...sel }, null, 2));
      else if (format === "explain") console.log(explainReport(sel, map));
      else console.log(sel.mode === "all" ? "ALL" : sel.mode === "none" ? "NONE" : playwrightArgs(sel).join(" "));
      return;
    }
    case "run": {
      const { sel, map } = currentSelection();
      console.log(explainReport(sel, map) + "\n");
      if (sel.mode === "none") return;
      const r = npx(["playwright", "test", ...playwrightArgs(sel), ...afterDashes()], { stdio: "inherit" });
      process.exitCode = r.status ?? 1;
      return;
    }
    case "audit": {
      const [selFile, resultsFile] = rest;
      if (!selFile || !resultsFile) throw new Error("Usage: tia audit <selection.json from `tia select --format json`> <Playwright JSON report of a full run>");
      const sel = JSON.parse(readFileSync3(selFile, "utf8"));
      const report = JSON.parse(readFileSync3(resultsFile, "utf8"));
      const testDir = loadConfig().testDir;
      const failed = failingTests(report, testDir);
      if (sel.mode === "all" || sel.keys === void 0) {
        console.log("Audit: the selection ran everything; nothing to check.");
        return;
      }
      const selected = new Set(sel.keys);
      const missed = failed.filter((k) => !selected.has(k));
      const flakySkipped = flakyTests(report, testDir).filter((k) => !selected.has(k));
      if (flakySkipped.length) {
        console.log(`Flaky, not counted: ${flakySkipped.length} test(s) outside the selection failed and then passed on a retry:`);
        for (const f of flakySkipped) console.log(`  * ${f}`);
      }
      if (!failed.length) console.log("Audit: the full run passed; nothing to check.");
      else if (!missed.length) console.log(`Audit: all ${failed.length} failing test(s) were in the selection.`);
      else {
        console.log(`MISSED BY SELECTION: ${missed.length} of ${failed.length} failing test(s) were not selected for this change:`);
        for (const m of missed) console.log(`  * ${m}`);
        console.log(`${failed.length > missed.length ? "The change was still caught by the selected tests" : "Selection alone would have let this change through"}. Please report it: a rule needs fixing.`);
        process.exitCode = 1;
      }
      return;
    }
    case "explain": {
      const target = rest[0];
      if (!target) throw new Error("Usage: tia explain <file>[:<line>]");
      const m = /^(.*?)(?::(\d+))?$/.exec(target);
      const [file, line] = [m[1], m[2] ? Number(m[2]) : void 0];
      const map = readMap();
      const users = map.tests.filter((t) => t.files[file]);
      const loaders = map.tests.filter((t) => t.files[file] || t.assets.includes(file));
      if (line !== void 0 && map.structure[file] && intersects(map.structure[file].moduleLines, [line]).length) {
        console.log(`${file}:${line} is module-level code (it runs when the file loads), so a change there selects all ${loaders.length} tests that load the file.`);
        return;
      }
      const hits = line === void 0 ? loaders : users.filter((t) => intersects(t.files[file], [line]).length);
      if (!hits.length) {
        console.log(`No recorded test runs ${target}. A change here would ${users.length ? "select nothing (untested line)" : "run ALL tests (unknown file)"}.`);
        return;
      }
      console.log(`${hits.length} of ${map.tests.length} tests run ${target}:`);
      for (const t of hits) console.log(`  * ${t.title}  [${t.file}:${t.line}]`);
      return;
    }
    case "stats": {
      const map = readMap();
      const files = [...new Set(map.tests.flatMap((t) => Object.keys(t.files)))].sort();
      console.log(`Map of commit ${map.commit.slice(0, 12)}, recorded ${map.createdAt} (${map.recordings} recording(s)): ${map.tests.length} tests
`);
      console.log("file".padEnd(40), "tests  lines run / lines in file");
      for (const f of files) {
        const users = map.tests.filter((t) => t.files[f]).length;
        const covered = linesCoveredInFile(map, f).reduce((n, [s, e]) => n + e - s + 1, 0);
        let total = "?";
        try {
          total = String(readFileSync3(f, "utf8").split("\n").length);
        } catch {
        }
        console.log(f.padEnd(40), String(users).padStart(5), `  ${covered} / ${total}`);
      }
      return;
    }
    case void 0:
    case "help":
    case "--help":
      console.log(USAGE);
      return;
    default:
      console.log(USAGE);
      process.exitCode = 1;
  }
}
var USAGE = `tia: run only the Playwright tests a code change can affect

  tia init        set up this project (.tia.json and the next steps)
  tia doctor      check the setup and say how to fix what's missing
  tia record      full run with coverage -> ${MAP_FILE} (from a clean, committed tree)
  tia select      which tests to run for your changes (--format args|explain|json)
  tia run         print why, then run just those tests (-- <playwright args>)
  tia explain <file>[:<line>]   which tests run this file or line
  tia stats       what the map covers
  tia audit <selection.json> <results.json>   did a selection skip a failing test?

Guide: https://github.com/nitesh00747/smart-test-selection/blob/main/docs/ADOPT.md`;
process.stdout.on("error", (e) => {
  if (e.code === "EPIPE") process.exit(0);
  throw e;
});
main().catch((e) => {
  console.error(`tia: ${e.message}`);
  process.exitCode = 2;
});
