# Adopt it in 30 minutes

You have a Playwright suite. At the end of this page, pull requests run only the tests their change
can affect, and `main` keeps the map fresh.

```mermaid
flowchart LR
    A["1 Install"] --> B["2 tia init"] --> C["3 One import"] --> D["4 Server coverage"] --> E["5 tia doctor"] --> F["6 tia record"] --> G["7 Try a change"] --> H["8 CI"]
```

**You need:** Node 22+, git, Playwright tests that run in Chromium (recording uses Chromium's coverage; your
other browsers keep running as they are).

---

## 1. Install (1 min)

```bash
npm i -D github:nitesh00747/smart-test-selection#v1
```

✔️ `npx tia --help` prints the commands.

## 2. `npx tia init` (2 min)

It asks four questions and writes `.tia.json`:

| Question | Example answer | Why it matters |
|---|---|---|
| Folder with your Playwright tests | `tests` | Spec changes run their own file; helper changes run everything |
| Where is your browser code served from? | `/assets/=web/dist/,/=web/` | Turns the URLs the browser loads into files in your repo |
| Is your app server a Node app? | `y` | Then server code selects tests too (step 4) |
| Write a GitHub Actions workflow? | `y` | Step 8, done for you |

The second answer is a list of `/url-prefix/=folder/` pairs, longest prefix first. For a bundled
front end (Vite, webpack), point the bundle's URL prefix at the **build output folder**, where its
`.map` files are; selection then works on your source files through the source maps.

✔️ `.tia.json` exists, and `.tia/` is in `.gitignore`.

## 3. One import (2 min)

In your specs, or your shared fixtures file:

```diff
- import { test, expect } from '@playwright/test';
+ import { test, expect } from 'smart-test-selection/playwright';
```

Already extending `test`? Wrap it instead:

```ts
import { withTia } from 'smart-test-selection/playwright';
export const test = withTia(base.extend({ /* your fixtures */ }));
```

Outside recording, this does nothing.

## 4. Server coverage (5 min)

**Node server:** start it with the hook. No code changes; it does nothing unless recording.

```ts
// playwright.config.ts
webServer: {
  command: 'node --import smart-test-selection/node server/index.js',
  env: { TIA_CONTROL_PORT: '9339' },     // matches "servers" in .tia.json
  reuseExistingServer: !process.env.CI && process.env.TIA_RECORD !== '1',
},
```

One shared server can only tell tests apart if they run one at a time while recording, so `tia init`
puts `"recordArgs": ["--workers=1"]` in `.tia.json` (recording refuses to run otherwise). Normal runs
stay parallel. Two Node services (say an API and a web server)? Give each its own `TIA_CONTROL_PORT`
and list both in `"servers"`. The control endpoint only exists while recording, on 127.0.0.1. (If each worker
starts its own app, set the worker fixture `tiaServers` instead: see `examples/bookshop/e2e/fixtures.ts`.)

**Java or .NET server:** add a *collector*: a command that writes the coverage since its last run,
then resets it. These are starting points, not tested here; check your tool's docs.

```jsonc
// .tia.json
"collectors": [
  {
    "name": "api (JaCoCo)",          // app started with -javaagent:jacocoagent.jar=output=tcpserver,port=6300
    "snapshot": "java -jar jacococli.jar dump --address localhost --port 6300 --reset --destfile .tia/j.exec && java -jar jacococli.jar report .tia/j.exec --classfiles target/classes --sourcefiles src/main/java --xml {out}",
    "format": "jacoco",
    "sourceRoots": ["src/main/java"]
  },
  {
    "name": "api (.NET)",            // app started with: dotnet-coverage collect --server-mode --session-id tia "dotnet run"
    "snapshot": "dotnet-coverage snapshot tia --reset --output {out} --output-format cobertura",
    "format": "cobertura"
  }
]
```

Formats: `lcov`, `cobertura`, `jacoco`. These reports have no function boundaries, so a change in such
a file runs every test that used the file. Still much less than the whole suite.

## 5. `npx tia doctor` (1 min)

```text
✅ tests use the recording fixture
✅ serve /assets/ -> web/dist/
✅ server coverage hook found (--import smart-test-selection/node)
⚠️  no coverage map yet: every run selects all tests
     -> Commit, then `npx tia record`
```

Fix every ❌; each line says how.

## 6. Record (5 min)

```bash
git commit -am "Set up smart test selection"
npx tia record
```

✔️ `Coverage map: 42 tests, 37 files ... -> .tia/map.json`. Then `npx tia doctor` again: it lists
any URLs the browser loaded that no `serve` entry maps.

## 7. Try a change (2 min)

Change one line of server or browser code, then:

```bash
npx tia select --format explain    # which tests, and why
npx tia run                        # run just those
```

## 8. CI (5 min)

`tia init` wrote `.github/workflows/tia.yml`. Its core:

```yaml
- uses: actions/checkout@v4
  with: { fetch-depth: 0 }
# ... setup-node, npm ci, playwright install ...
- uses: nitesh00747/smart-test-selection@v1   # same version as the npm install (#v1)
  with:
    mode: ${{ github.event_name == 'push' && 'record' || 'select' }}
```

| Event | What happens |
|---|---|
| Push to `main` | Full run with coverage, map saved in the Actions cache, and an **audit**: would the previous map's selection have missed a test that fails now? |
| Pull request | Only the affected tests. No map yet? Everything, with the reason. |

The selector runs from the action's own copy, not from the pull request, so a pull request can't
change the rules it is judged by.

## 9. Shadow mode first (a few weeks)

Keep your full suite running on pull requests too, next to the selected run, and watch the audit on
`main`. When selection never misses, switch pull requests to selected only.

---

## When something's off

| Symptom | Cause | Fix |
|---|---|---|
| `tia record` refuses to start | Uncommitted changes | Commit or stash: a map describes one commit |
| Everything always runs | A file no test touched changed, or config/dependency changes | `tia select --format explain` says which file; add it to `ignore` if it can't affect tests |
| `0 tests` recorded | Specs don't use the fixture | Step 3; `tia doctor` |
| No server files in `tia stats` | Server not started with the hook, or a reused server | Step 4; `reuseExistingServer` must be false while recording |
| `URLs aren't mapped to files` | Missing `serve` entry | Add the URL prefix and its folder |
| Map is many commits behind | Recording only sometimes | Record on every push to `main` (step 8) |

## Cheat sheet

| Command | What it does |
|---|---|
| `npx tia init` | Set up `.tia.json` (and the workflow) |
| `npx tia doctor` | Check the setup |
| `npx tia record` | Full run with coverage, makes the map |
| `npx tia select --format explain` | Which tests, and why |
| `npx tia run` | Run only those |
| `npx tia explain <file>:<line>` | Which tests run a line |
| `npx tia stats` | What the map covers |

How it decides, and its limits: [HOW-IT-WORKS.md](HOW-IT-WORKS.md).
