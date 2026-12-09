# How it works

## 1. Record: which code does each test run?

`tia record` runs the whole suite once with coverage on (`TIA_RECORD=1`). It refuses to start with
uncommitted changes: a map describes exactly one commit, or its line numbers are wrong for every
later diff. The Playwright fixture (`smart-test-selection/playwright`, `src/recorder.ts`) does the work.

- **Node server code**: the app is started with `--import smart-test-selection/node` (`src/node.ts`).
  While recording, that starts V8 *precise coverage* before the app loads and opens a control
  endpoint; after each test the fixture calls `POST /coverage`, which returns the counts since the
  last call and resets them. The app's code doesn't change.
- **One shared server, or one per worker**: with one shared server, tests must run one at a time
  while recording (`"recordArgs": ["--workers=1"]`), or their coverage mixes. If every worker starts
  its own app (the bookshop example), set the fixture `tiaServers` per worker and record in parallel.
- **Other back ends**: a *collector* command dumps and resets coverage (JaCoCo, Cobertura, LCOV)
  before and after each test (`src/formats.ts`). No function boundaries there, so file-level.
- **Browser code**: Chromium's V8 coverage of the test's page. If the page runs a **bundle** (Vite,
  webpack, esbuild), its source map turns bundle coverage back into source-file coverage
  (`src/sourcemap.ts`). URLs become files through `"serve"` in `.tia.json`. Try it in the bookshop with
  `BUNDLE=1 npx tia record`, which serves a minified esbuild bundle.
- **Stylesheets**: Chromium's CSS coverage: which rules the page used.
- **Everything else the test's browser contexts loaded** (other pages, popups, extra contexts,
  workers, HTML, images): there is no line coverage for those, so the whole file counts.
- **The shape of every file**: V8 reports every function's span. Code outside all functions is
  *module-level*: it runs when the file loads, for everyone who loads it.

V8 reports ranges of characters with a count, nested: a function, then the blocks inside it. A
later range overrides the earlier one, so an `if` branch that never ran inside a function that did
shows up as not executed (`src/coverage.ts`). Each test becomes a fragment in `.tia/fragments/`, and
`build-map` merges them into `.tia/map.json` with the **commit** and the **selection config** in
force at that commit.

`npx tia record -- --repeat-each=2` records twice and merges (a union of lines), so a branch that
depends on timing is more likely to be seen.

## 2. Diff: what changed since that commit?

`git diff -U0 --find-renames --relative <map commit>`, plus uncommitted and untracked files
(`src/diff.ts`). There is no `--since`: the map's line numbers are only valid against its own commit.

- changed or deleted lines: their old line numbers
- pure insertions: the base line the new code follows; whether that spot is inside a function or
  at module level decides who is affected
- hunks that only touch comments, blank lines or indentation are dropped
- `--relative` makes a project in a subfolder of a monorepo work

## 3. Select: the rules, in order, per changed file

| Change | Tests selected |
|---|---|
| Built-in run-all list: `.tia.json`, `package.json`, lock files, Playwright config | **all** |
| Run-all list from `.tia.json` (in the bookshop: `scripts/`, `app/data/`, `app/server.js`, `tsconfig.json`) | **all** |
| Ignored (`*.md`, `docs/`); for a rename, both paths must be ignored | none |
| A spec file | that whole file |
| Other test code (fixtures, helpers) | **all** |
| Only comments, blank lines or indentation (a `//` counts as a comment only at the start of a line or after `;` `{` `}` `)` `,` `]`, never inside quotes) | none |
| A module-level line, or new code inserted outside every function | every test that **loaded** the file |
| ...in a server module that was imported lazily, during a test (`await import()`) | **all** (it stays loaded for every later test) |
| Lines inside functions, or code inserted inside a function | the tests that ran those lines |
| Lines no test ran | none (untested or dead code; the report says so) |
| A CSS declaration inside a rule some tests used | those tests |
| A CSS selector, brace, or a rule no test used (it could start matching) | every test that loaded the stylesheet |
| An asset (HTML, images, binary files) | the tests that loaded it |
| A new file, or one no test touched | **all** |
| A deleted or renamed code file (its importers break, maybe the whole app) | **all** |
| A deleted or renamed asset | the tests that loaded it |

The config is read **from the map**, not from the working tree, and the run-all list is checked
before the ignore list, so a change can't loosen its own selection. When in doubt it runs more.

## 4. In CI: the reusable action (`action.yml`)

- **Push to `main`** (`mode: record`): the full suite runs with coverage, and the map is cached
  under the commit. Before that, the previous map's selection for this push is saved, and
  `tia audit` checks it against the full run: a failing test that selection would have skipped is
  reported as **MISSED BY SELECTION** and fails the job. A skipped test that failed and then passed
  on a retry is listed as flaky but doesn't fail the job, since Playwright passed the run. `main`
  always runs everything.
- **Pull request** (`mode: select`): restore the newest map and run only the selected tests. The
  selector runs from the action's own copy (the ref in `uses:`), not from the pull request, so a
  pull request can't change the rules it is judged by. No map, or a map commit missing from the
  checkout, means run everything, with the reason in the job summary.

## Known limits

| Limit | Effect | Why it's acceptable here |
|---|---|---|
| Line granularity | A one-line `a ? b : c` counts as run when either side ran | Runs extra tests, never fewer |
| Lines that mix module-level code and a function (`apply: (x) => ...` inside a top-level object) | Count as module-level: every loader runs | Extra, not missing |
| A crash at load time (a module-level `throw`) breaks every test, but only the file's loaders are selected | Some failing tests are "missed" | The selected tests fail too, so the change can't get through (the experiment counts this as missed, not escaped) |
| In a bundle, `import` lines and `export` keywords don't exist | Imports count as module-level; a function header counts for the tests that call it | The bundler fails the build on a broken import |
| Recorded in Chromium only | A Firefox- or WebKit-only code path isn't in the map | Run all browsers on `main` |
| Paths that depend on timing or random data | A branch may be taken in a later run but not while recording | `--repeat-each`; `main` runs everything and audits |
| Shared state between tests | A subset can see different state than the full run | One server per worker; tests start from a clean cart |
| Outside the code: env vars, services, browser versions | Not in the diff | Put such files on the run-all list |
| Indentation inside a multi-line template counts as cosmetic | A change that only matters inside `<pre>` or `white-space: pre` is skipped | Rare in UI code; assertions normally ignore whitespace |
| Service workers and cross-process iframes | Their scripts may not be seen at all | Not used here; such files fall back to run-all as "untouched" |
| A hostile pull request can still change dependencies (`package-lock.json`) that CI installs | It runs everything, but with its own installed tools | Selection saves time; it is not a security boundary. `main` re-runs everything |
