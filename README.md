# Smart test selection

**Run only the UI tests your change can affect.** A learning project in *test impact analysis* for Playwright.

```mermaid
flowchart LR
    A["🎬 Record<br/>full run with coverage"] --> B["🗺️ Map<br/>test → lines it ran"]
    C["✏️ Your change<br/>git diff"] --> D{"🎯 Select"}
    B --> D
    D --> E["▶️ Run only<br/>the affected tests"]
```

```text
$ npm run select -- --format explain
  - app/server/reviews.js: line 19 changed, run by 1 test

Run 1 of 23 tests:
  * reviews > a posted review shows up with the average rating  [e2e/book.spec.ts:25]
      because app/server/reviews.js line 19 changed, and this test ran it
```

## How it decides

| You changed… | Tests that run |
|---|---|
| 🔧 A line inside a function | ✅ only the tests that ran that line |
| 📄 Top-level code (a constant, an import) | 📦 every test that loads the file |
| 🎨 A CSS declaration | ✅ the tests that used that rule |
| ⚙️ Config, dependencies, the tool, a new or moved file | 🔁 **everything** (when unsure, run more) |
| 📝 Docs, comments, whitespace | ⏭️ nothing |

## Is it safe?

93 planted bugs and edits, each checked against the **full** suite ([details](examples/bookshop/docs/EXPERIMENT.md)):

| Bugs that got past selection | Failing tests left out | Tests run on average |
|:---:|:---:|:---:|
| **0** | **0 of 489** | **48%** |

Same result with a bundled front end ([details](examples/bookshop/docs/EXPERIMENT-BUNDLE.md)).

## Use it in your project

```bash
npm i -D github:nitesh00747/smart-test-selection#v1
npx tia init        # a few questions -> .tia.json (+ CI workflow)
```

```mermaid
flowchart LR
    S1["1️⃣ One import<br/>in your tests"] --> S2["2️⃣ One flag<br/>on your server"]
    S2 --> S3["3️⃣ tia doctor"]
    S3 --> S4["4️⃣ tia record"]
    S4 --> S5["5️⃣ CI action"]
```

| Step | What you change |
|---|---|
| 1️⃣ Tests | `import { test, expect } from 'smart-test-selection/playwright'` |
| 2️⃣ Node server | `node --import smart-test-selection/node server.js` (Java/.NET: a coverage collector) |
| 3️⃣ Check | `npx tia doctor` says what's missing and how to fix it |
| 4️⃣ Record | `npx tia record` → `.tia/map.json` |
| 5️⃣ CI | `uses: nitesh00747/smart-test-selection@v1` with `mode: record` on main, `select` on pull requests |

📘 **[Adopt it in 30 minutes](docs/ADOPT.md)**, step by step with checkpoints.
💡 Start in shadow mode: run the selected tests *and* the full suite for a few weeks, then switch.

## Examples

| Example | Shows |
|---|---|
| [`examples/bookshop`](examples/bookshop) | One app server per worker, CSS rules, bundle mode, the safety experiment |
| [`examples/notes`](examples/notes) | A normal project adopted by following the guide: shared `webServer`, Vite-style bundle |

## Commands

| Command | What it does |
|---|---|
| `npx tia init` | Set up `.tia.json` (and the CI workflow) |
| `npx tia doctor` | Check the setup, with a fix for each problem |
| `npx tia record` | Full run with coverage → `.tia/map.json` |
| `npx tia select --format explain` | Which tests to run, and why |
| `npx tia run` | Run only those tests |
| `npx tia explain <file>:<line>` | Which tests run this line |
| `npx tia stats` | What the map covers |

Node 22+ · Linux, macOS, Windows · [How it works and known limits](docs/HOW-IT-WORKS.md) · MIT
