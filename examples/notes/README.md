# Smart test selection: notes example

A notes app that was an ordinary Playwright project, then adopted smart-test-selection by following
[docs/ADOPT.md](../../docs/ADOPT.md) and nothing else. Unlike the bookshop, it has one shared server
started by Playwright's `webServer`, and a bundled front end (`web/src` → `web/dist`, with source maps).

What adopting changed (from `npx tia init` and the guide):

| File | Change |
|---|---|
| `package.json` | `smart-test-selection` added |
| `.tia.json` | written by `npx tia init --serve "/assets/=web/dist/,/=web/" --node-server` |
| `.gitignore` | `.tia/` added by `tia init` |
| `tests/notes.spec.ts` | `test` and `expect` imported from `smart-test-selection/playwright` |
| `playwright.config.ts` | server started with `--import smart-test-selection/node`, `TIA_CONTROL_PORT`, no reuse while recording |

```bash
npx tia doctor
npx tia record
npx tia select --format explain
```
