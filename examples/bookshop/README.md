# Smart test selection: bookshop example

A small bookshop (Node server, plain browser JavaScript) with 23 Playwright tests, set up exactly as
any project would use [smart-test-selection](../../README.md):

| What | Where |
|---|---|
| The one-import fixture | `e2e/fixtures.ts`: `import { test } from 'smart-test-selection/playwright'` |
| Server coverage | `e2e/app-server.ts`: `node --import smart-test-selection/node app/server.js` (one app per worker) |
| Config | `.tia.json` |
| Safety experiment | `experiments/run.ts`, results in `docs/EXPERIMENT.md` |

```bash
npm run record          # full run with coverage
npm run select          # which tests your change affects, and why
npm run test:selected   # run only those
npm run experiment      # plant bugs, check none get past selection
```
