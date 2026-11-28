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

93 planted bugs and edits, each checked against the **full** suite ([details](docs/EXPERIMENT.md)):

| Bugs that got past selection | Failing tests left out | Tests run on average |
|:---:|:---:|:---:|
| **0** | **0 of 435** | **45%** |

Same result with a bundled front end ([details](docs/EXPERIMENT-BUNDLE.md)).

## Try it

```bash
npm install && npx playwright install chromium
npm run record                         # 1. build the map (from a clean, committed tree)
# ...change some code...
npm run select -- --format explain     # 2. see which tests and why
npm run test:selected                  # 3. run just those
```

## Use it in your project

```mermaid
flowchart LR
    S1["1️⃣ Turn on<br/>coverage"] --> S2["2️⃣ Record on<br/>merge to main"]
    S2 --> S3["3️⃣ Select on<br/>pull requests"]
    S3 --> S4["4️⃣ main runs all<br/>+ audits misses"]
```

| Step | What to copy from this repo |
|---|---|
| 1️⃣ Coverage | Browser: `e2e/recorder.ts` (Playwright fixture). Server: the `TIA_COVERAGE` block in `app/server.js` (Node). For Java/.NET servers use JaCoCo or Coverlet. |
| 2️⃣ Record | `scripts/record.ts` + the `record` job in `.github/workflows/ci.yml` |
| 3️⃣ Select | `src/` (the tool) + the `selected` job in CI |
| 4️⃣ Tune | `.tia.json`: what always runs everything (`runAll`) and what never runs tests (`ignore`) |

> 💡 **Start in shadow mode:** for a few weeks, run the selected tests *and* the full suite, and compare. Switch over once selection never misses.

## Commands

| Command | What it does |
|---|---|
| `npm run record` | Full run with coverage → `.tia/map.json` |
| `npm run select -- --format explain` | Which tests to run, and why |
| `npm run test:selected` | Run only those tests |
| `npm run tia -- explain <file>:<line>` | Which tests run this line |
| `npm run tia -- stats` | What the map covers |
| `npm run experiment` | Re-measure safety and savings |

Node 22+ · Linux, macOS, Windows · [How it works and known limits](docs/HOW-IT-WORKS.md) · MIT
