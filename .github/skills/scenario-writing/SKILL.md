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

## Steps that check what they say

`npm run lint:scenarios` (and `lint:scenarios:unused` in `npm run check`)
guards the habits whose absence let bugs through:

- A step uses every value of its sentence: never a `_`-prefixed parameter.
  "I add an overworld shop at (x, z)" finds the mock shop at those
  coordinates (and fails for an unknown place), "I have "Iron Ingot" in my
  favorites" stores that item, not whatever row comes first.
- A `Then` asserts the value it names: "the route distance should be 506
  blocks" reads 506, "all "X" trade rows should show filled stars" checks
  X's stars. Visible is not a value.
- A `Given` that describes the fixture ("the next shop is at (100, 200)")
  checks it against the page instead of being an empty comment.
- Choose fixtures that tell the behaviours apart: two sort orders that give
  the same list, or a nearest stop that stays nearest after a move, prove
  nothing. Say in a comment why the fixture would fail without the feature.
- "Nothing happened" needs time to pass first: run `page.clock` past the
  interval (or let a Back settle) before asserting that no poll, no move or
  no navigation took place.
- Measure only what shows: on a touch screen (`@touch`) the mouse-only rows
  are hidden, and a hidden element measures 0.
- Rewriting a scenario with a feature keeps its coverage: an unused step is
  what a deleted scenario left behind; bring it back or delete the step on
  purpose, and update the feature's intro comment and the ADR with it.

## Tags and special suites

- Every feature file has an `@error`, a `@touch` and a `@keyboard` scenario
  (`lint:scenarios`; the files that don't yet are in
  `scripts/scenario-tags-baseline.json`, which only shrinks:
  `npm run lint:scenarios:baseline`). A feature with no such aspect (nothing
  to press; no failure of its own, or one another feature's scenario pins)
  says so on the feature: `@no-touch` with a comment
  `# @no-touch: <reason>` above `Feature:`, naming that other scenario when
  there is one. `@touch` is not only a label: the fixtures then emulate a
  touch screen (`isMobile`, `hasTouch`, coarse pointer).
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
