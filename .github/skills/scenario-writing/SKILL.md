---
name: scenario-writing
description: Use when writing or changing Gherkin scenarios (features/*.feature, features/steps/) or Playwright specs (tests/*.spec.ts) in pvc-trades - which fixtures and helpers to use for shop data, config, players, tiles, device sync, the game mod, map art, touch, outages and timers, and how to wait without sleeping.
---

# Scenario writing

The testing rules are in [AGENTS.md](../../../AGENTS.md) ("Testing"); this
is the catalogue of fixtures and helpers, and the habits that keep the E2E
suite fast and stable. A feature needs at least one scenario each for the
happy path, an error, touch and keyboard (the `new-feature` skill).

## Where things are

- Specs import `test` from `tests/helpers/global-setup.ts`; step files import
  `Given/When/Then` from `features/steps/fixtures.ts`. Both disable
  animations (`tests/helpers/disable-animations.ts`) and mock the optional
  Workers (`tests/helpers/default-endpoint-mocks.ts`: player stream 404,
  empty history (no points, trends or new trades), telemetry 204 recorded in
  the `telemetryBeacons` fixture); a route a test registers later wins.
- App setup: `tests/helpers/app.ts` (`mockShopData`, `openApp`,
  `waitForTrades`). Shared step helpers: `features/steps/helpers/`.

## Mocks (never hit real endpoints)

Every scenario sets up its own shop data (`mockShopData`, or a Background
step that calls it). On `localhost` the app reads `public/data.json` when
nothing is mocked, so a scenario without it passes on a machine that ran
`npm run fetch-data` and fails in CI, which has no such file: run new
scenarios once with `public/data.json` moved away.

| What | Helper |
|------|--------|
| Any endpoint | `page.route` with the patterns in `tests/helpers/endpoints.ts` |
| Config | `mockConfigRoute()` in `tests/helpers/test-config.ts`; pass `historyUrl`/`telemetryUrl` to enable those features |
| Players | `tests/helpers/player-mocks.ts` (`mockPlayerStream()` for SSE) |
| Map tiles | `tests/helpers/tile-map-mocks.ts` |
| Admin shops | `tests/helpers/admin-shop-mocks.ts` |
| Device sync | the `syncServer` fixture (`tests/helpers/sync-server-mock.ts`): the real sync Worker in the test process, shared by `page` and the `phone` fixture (a second browser context), and a scripted game mod |
| The game mod | the scripted mod reports with `reportPosition()` and drops with `disconnect()` |
| Sync failures | the server can take a page's network away (`disconnect(page)`/`reconnect(page)`), send it any message (`sendToPage`) or add unknown fields (`addUnknownFields`) |
| Map art end to end | `tests/helpers/map-art-server.ts` runs the real sync and history Workers on the `syncServer` fixture's history database (mod reports, signing, groups, hand-made layouts) |
| Touch swipes | `features/steps/helpers/touch.ts` |
| Requests that fail until "the connection is back" | `features/steps/helpers/outage.ts` |
| A failing lazy chunk | abort it with a regex matching both the dev `.ts` and the built `-<hash>.js` URL |

Worker unit tests (`workers/*/index.test.ts`) stub `fetch`, run D1 on
`tests/helpers/d1-stub.ts` (node:sqlite) and Durable Objects on
`tests/helpers/sync-worker-stub.ts`.

## Waiting, never sleeping

- `waitForTimeout` is a lint error in `tests/` and `features/`. Wait for
  conditions (`expect(...).toBeVisible()`, `expect.poll`).
- Timers: `page.clock.install()` before the page loads, then the "N seconds
  pass" step. Navigation features install the clock in their Background
  (`Given time runs on a controllable clock`); `stepClockUntilPosition()` in
  `features/steps/helpers/navigation.ts` runs it to the next player poll.
- Transitions are off in tests (ADR-003), but what code changes in an
  animation frame (the virtual list) settles a frame late: poll layout.
- Maps appear after Leaflet loads: poll for `__leafletMap`/`__navMap`. The dev
  server and `--mode e2e` builds also expose `refreshShopData()`,
  `__showToast`, `__currentPlayerPosition`, `__reportedPositions` and the nav
  map state (`__navMapWorld`, `__navMapCenterTileX/Z`, `__navCurrentRoute`,
  `__navCurrentWorldRoute`); see `src/test-globals.d.ts`.
- Features that load on demand after the rows show (the history updates,
  maps) take a moment: wait for their effects, never assume them at once.
- A scenario that presses keys in a search field waits for its menu first
  ("the want/give field's suggestions should be open"): until the lazy menu
  code arrives, Escape clears the field by design.

## Tags and special suites

- `@wip` scenarios describe behaviour not built yet, each with a comment
  why; bddgen leaves them out like `@skip`.
- The main E2E config blocks service workers; service worker tests run on a
  preview build (`tests/pwa.spec.ts`, `npm run test:e2e:pwa`). The PWA
  update tests change `dist-pwa/sw.js` on disk and run one at a time.

## Running a few

On a shared machine run only what you changed, on your own port:
`$env:PORT='5241'; npx bddgen; node node_modules/@playwright/test/cli.js test --project=chromium --workers=2 --grep "<feature or scenario>"`
(specs: `--project=chromium-spec tests/foo.spec.ts`). A `--grep` containing
`|` must go through `node node_modules/@playwright/test/cli.js` on Windows.
