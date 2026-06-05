# E2E Testing (Playwright + Chrome Extension)

Full browser tests for Pixel Perfect using **real Chrome** with the unpacked extension loaded.

## Prerequisites

- Playwright Chromium (`npx playwright install chromium`)
- `npm install`

## Commands

```bash
# Unit tests only (fast)
npm test

# Build extension + run all E2E feature tests (headed Chrome)
npm run test:e2e

# Unit + E2E
npm run test:all

# Interactive Playwright UI
npm run test:e2e:ui
```

`pretest:e2e` automatically:

1. Generates PNG fixtures (`tests/e2e/fixtures/`)
2. Builds extension to `.output/chrome-mv3`
3. Starts static server for test page on port **3456**

## What E2E covers

| Feature | Test |
|---------|------|
| Content script inject | shadow host `#pixel-perfect-root` |
| Side panel UI | title, file input |
| Upload layer | thumbnail + canvas 400×300 |
| Opacity / Scale / X/Y | sliders sync to overlay |
| Toggle overlay (button + H key) | canvas display |
| Lock / Click-through | pointer-events |
| Fit / Reset | controls |
| Multi-layer + thumbnail switch | 2 images |
| Keyboard nudge | ArrowRight +1px |
| Export | JSON download |
| Persistence | reload page |
| Delete layer | thumbnail removed |
| Import | restore from export |

## Reports

- HTML report: `tests/e2e/report/`
- Traces/screenshots on failure in `test-results/`

## Notes

- E2E runs **headed** in Playwright **Chromium** (Google Chrome blocks sideload flags; extensions do not work in headless mode).
- Uses isolated profile: `.playwright-profile/` (gitignored).
- `ObjectMultiplex` warnings in console come from other extensions — ignore during local runs; profile is clean on first run.
