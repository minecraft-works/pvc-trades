# AGENTS.md

Guide for AI agents (and humans) working on this repository. This project is
built and maintained by AI agents, so this file is the single source of truth
for conventions. Keep it accurate: when you change a convention, a command or
the structure, update this file in the same change.

## Project

Minecraft shop trade viewer for the PeacefulVanilla server: search ~7k shop
trades, judge deals (deviation from the median price), plan a shopping route,
navigate it live on the server's map, watch prices and share carts. Static
site (Vite, installable PWA) deployed to GitHub Pages; data comes from
Cloudflare Workers (`workers/`) and the map server:

| Data | Source | Config (`public/config.json`) |
|------|--------|--------|
| Shop trades | `workers/shops` (`pvc-shops`): proxies `…/shops/data.json` with CORS, ETag/304, and appends the admin shops from the mapper (ADR-024) and the ones reported from the game mod (ADR-048); edge-cached up to 15 s (`s-maxage`, ADR-040) | `dataUrl`, `dataRefreshMs` |
| Live players | `workers/players` (`pvc-players`): `…/maps/tiles/players.json`; `GET /stream` pushes changes as SSE (ADR-027); JSON list edge-cached 1 s, stream never (ADR-040) | `VITE_PLAYERS_URL` (default in `src/map/players.ts`), `squaremap.playerRefreshMs` |
| Price history, new trades, shop deals for the game mod, map art pictures | `workers/history` (`pvc-history`): read-only D1 API, written hourly by `scripts/history-snapshot.ts` (ADR-029, ADR-034, ADR-046: `docs/shop-deals.md`); map art written by the sync Worker (ADR-049: `docs/map-art.md`), its colour signatures by the snapshot job | `historyUrl` (optional: unset hides it) |
| Telemetry | `workers/telemetry` (`pvc-telemetry`): `POST /collect` into Analytics Engine (ADR-028) | `telemetryUrl` (optional: unset sends nothing) |
| Device sync | `workers/sync` (`pvc-sync`): a SQLite Durable Object per account, WebSocket per device, pairing codes (ADR-045, protocol in `docs/sync-protocol.md`) | `syncUrl` (optional: unset hides Sync) |
| Map tiles | Loaded by the browser straight from the map server as `<img>` | `squaremap.baseUrl` |

Static data sits next to the config in `public/` (`core_currencies.json`,
`block_conversions.json`, `trade_conversions.json`); `analysis.*` tunes the
valuation. All of it is validated with the schemas in `types.ts`. On
`localhost` the app reads `public/data.json` instead of `dataUrl`
(`npm run fetch-data` downloads it).

## Commands

| Command | What it does |
|---------|--------------|
| `npm run dev` | Dev server at http://localhost:5173/pvc-trades/ |
| `npm run dev:players` | Dev server that also serves the players Worker (and its stream) locally |
| `npm run dev:sync` | Dev server that also runs the sync Worker (HTTP and WebSocket, in memory on Node's SQLite) and points `syncUrl` at it: try device sync with two browser profiles |
| `npm run fetch-data` | Download live shop data to `public/data.json` (gitignored) |
| `npm test` | Unit tests (Vitest: src, tools, workers, scripts) |
| `npm run typecheck` | Incremental TypeScript 7 `tsc` (`@typescript/native`, ~1 s warm) over src, tests, features, scripts, tools, workers, plus `src/pwa/tsconfig.json` (service worker) |
| `npm run lint` | oxlint (via `scripts/run-oxlint.ts`, type-aware rules through `oxlint-tsgolint`) and cached multi-threaded ESLint in parallel; `lint:oxlint`, `lint:eslint`, `lint:fix` |
| `npm run check:fast` | Push gate (~8 s): typecheck, unit tests, oxlint, stylelint, htmlhint, file names, parse safety |
| `npm run check` | Full gate, in parallel: typecheck, all linters, knip, file names, lockfile, dependency rules, coverage |
| `npm run test:e2e` | Playwright-BDD scenarios + Playwright specs on the dev server; `E2E_PREVIEW=1` tests a `--mode e2e` build in `vite preview` (CI does) |
| `npm run test:e2e:pwa` | Service worker tests against a preview build (`playwright.pwa.config.ts`) |
| `npm run build` | Production build to `dist/`, including `sw.js` |
| `npm run size` | Bundle size budget (`size-limit`, after a build) |
| `npm run telemetry:report [days]` | Vitals and errors from Analytics Engine (`CLOUDFLARE_ACCOUNT_ID`, `CF_ANALYTICS_TOKEN`) |
| `npx tsx tools/chatlog/run-parser.ts [file]` | Offline chat log parser |

Several worktrees can run E2E side by side: `PORT=5199 npm run test:e2e`
starts its own server on that port (Playwright otherwise reuses whatever runs
on 5173, which may be another checkout; preview mode never reuses one). On
Windows, run a `--grep` containing `|` as
`node node_modules/@playwright/test/cli.js test …`. In Windows PowerShell 5.1,
`curl.exe -H "If-None-Match: $etag"` loses the double quotes of the entity
tag (no 304 then); escape them as `\"` and check with `curl -v` (ADR-040). If typed lint reports
unresolved types after a merge or branch switch, delete
`node_modules/.cache/eslint`. Where Windows Smart App Control blocks
`tsgolint.exe`, `run-oxlint.ts` says so and has ESLint check oxlint's
type-aware rules instead (slower; CI is unchanged, ADR-025). Where it blocks
oxc-parser's native binding, knip (`scripts/run-knip.ts`) says so and parses
with `@oxc-parser/binding-wasm32-wasi`; that devDependency must equal the
installed oxc-parser version exactly (`lint:lockfile` checks it and prints the
`npm install -D -E` to run; Dependabot leaves it alone).

Feedback tiers (ADR-025):

| When | Runs |
|------|------|
| pre-commit (lint-staged) | oxlint `--fix`, cached ESLint `--fix`, stylelint, htmlhint on staged files; `vitest related` for staged src/tools/workers files |
| pre-push | `npm run check:fast` |
| CI, and **before you finish a change** | `npm run check`, plus `npm run test:e2e` when UI behaviour changed (`test:e2e:pwa` for service worker changes) |

Do not bypass the hooks with `--no-verify`; fix the failure.

## Where code goes

```
src/
├── main.ts              Composition root: creates the handlers in order, calls the app/ setup
├── app/                 Feature wiring sharing one App object (app.ts): *-setup.ts, lazy loaders, load-once.ts
├── library.ts           Pure: trade processing (mapping rules, shulker contents, location)
├── chest-space.ts       Pure: full chests deduced from stock, isTradable() (ADR-038)
├── identical-trades.ts  Pure: merges the trades a shop lists twice, when the feed fully describes them (ADR-045)
├── trade-key.ts         Pure: getTradeKey(), the stable identity of a trade
├── trade-cost.ts        Pure: cost parts and text
├── trade-line.ts        Pure: a trade as one line, give → get (drawn by rendering/trade-line-view.ts)
├── trade-share.ts       Pure: coordinates, chat sentence, advert text for selected trades
├── wiki-link.ts         Pure: Minecraft Wiki links, and the items of a trade the row menu lists (shulker contents)
├── types.ts             Types and Valibot schemas
├── constants.ts         Storage keys, CSS classes, selectors, thresholds the initial code uses (all in the initial bundle)
├── debug.ts             Namespaced debug loggers (see Debugging)
├── formatting.ts        Pure: formatName(), formatQuantity()
├── item-facts.ts        Pure: size/world facts from lore, lore cleaning, cosmetic enchantments
├── named-items.ts       Pure: currencies and claim blocks known by type + name (their lens, and priced under their name; any other renamed item is "Dirt “Diamond”", ADR-018)
├── enchantments.ts      Pure: an item's real enchantments, their names, short labels and search text
├── tile-coords.ts       Pure tile coordinate maths (single source of truth)
├── valuation/           Pure: buildValuation, valuation-model.ts (restoreValuation), rates (currency graph; rate-calculator.ts: the exchange rates dialog's calculator, ADR-019), price graph and yardsticks (ADR-037), flips and flip-story.ts (a flip as one trip with totals in one unit, ADR-044), flip-groups.ts (the same deal at several pairs of places as one card), trade chains (chains.ts, ADR-047; chain-scan.ts: every start and budget, ranked by profit; chain-lookups.ts: the start currencies), item identity, market summary
├── routing/             Pure: distances (route-distance.ts, initial), route optimisation (nearest neighbour + 2-opt) and navigation helpers (lazy)
├── interpolation/       Pure: player position spring-damper maths
├── polling/             Pure: createVisibilityPoller()
├── search/              Pure: query, text-match, enchant-match, trade-filter, sort-results, deviation (page lookup) and deviation-calculator (worker), shop-filter, lenses, biomes, scope, price-change, recent-searches, exclusion (`-term`), hidden-shops (+ hide-shop for lazy code), nearby (+ nearby-origin, lazy); search-sort.ts (DOM)
├── stores/              Class-based state stores with localStorage persistence (ADR-005); obsolete-storage.ts deletes the keys of removed features on load
├── data-loader/         Fetches and refreshes shop data; processes it in a module worker (shop-data.worker.ts, ADR-032); new-trade-keys.ts (pure, ADR-034)
├── rendering/           render.ts (lit helpers, Trusted Types default policy), icons.ts (line icons), trade table, virtual-list.ts (+ virtual-list-focus.ts: lazy roving tab stop and Home/End keys, ADR-007), toast, context menu
├── quick-search/        Field menus (menu-model.ts pure, menu-keys, menu-listbox, menu-view, menu-accept, autocomplete; lazy: field-menu (sections filter-menu, biome-menu, shop-menu; host types in field-menu-deps.ts) + price-change-menu via lazy-field-menu.ts, menu-list, recent-menu, exclude-menu), scope pills (lazy, IDs in submenu-ids.ts), URL sync
├── dialogs/             openDialog(), Exchange rates and Flips dialogs (rates-flips-dialogs, each with its own header button; rates-panel: the calculator, an amount of one currency in every other; flips-panel; flip-alert-toggle: the alert's bell in the Flips header), trade details, help (lazy; its legend is data in help-content.ts), the tabs' slide and swipe (tab-swipe.ts, lazy; its gesture rules pure in tab-swipe-gesture.ts)
├── cart/                Cart dialog, shopping list (pure), route and timeline (modes, ADR-050: dynamic or static, static-route.ts pure; the mode in stores/route-plan-store.ts, synced with the game mod), route copy (route-text.ts pure), removal undo (cart-restore.ts pure, cart-undo lazy), share links (share-*.ts, cart-share, import dialog)
├── bulk/                Bulk buy and sell planner (ADR-041): pure bulk-item, bulk-rates, bulk-piles, bulk-plan (list of needs → plan), bulk-sell (amount → buyers), bulk-variants (the items a search names), bulk-summary and bulk-sell-summary (the dialog's texts), cheaper-cart (cart → cheaper swaps) and cheaper-cart-summary (the notice's texts); lazy dialog (opened from the search fields' bulk buttons), item picker, amount controls and plan views
├── favorites/           Watchlist (dialog lazy) and price alerts (price-alerts.ts pure, notifier lazy); flip alert text and identity (flip-alerts.ts pure, ADR-044), shared hidden-tab refresh
├── history/             Price history: client, pure trend and sparkline maths, lazy view; lazy trends and new-trades clients (snapshot-updates.ts)
├── map-art/             Map art pictures from the game (ADR-049): pure map-colors (the game's palette, picture checks, inflate; shared with workers/sync) and map-art-index (lookup, the page's pictures with their places and sales); lazy client, rows (the rows' picture icon: opens the viewer, greyed when nobody sent it; turns on the Map Art button and follows `#map-art`), view (trade details), page, cards and viewer (the Map Art page over the trades: photos in justified rows, a click opens one full screen; Sort by Similar: pure map-art-signature (colour signatures, computed by the snapshot job), map-art-similarity and map-art-seriation (the order), map-art-grouping (its groups, some made by hand); lazy map-art-group-edit (dragging photos between groups in Arrange mode)), arrange (a trusted player drags maps into a larger picture: pure map-art-arrange-model, lazy dialog, mode and api); map-art-marks (the rows' icon state and opener, initial)
├── navigation/          Live navigation: nav-state, nav map (+tiles, route layers, player marker), player poll, updates, shop tooltip
├── map/                 leaflet.ts, shop map dialog (+tiles, markers, players, info) and results map (result-shops, results-map), tile pyramid, player feed (ADR-027) with the game mod's reported positions (player-presence.ts), my-position tracker (lazy, ADR-043)
├── sync/                Device sync (ADR-045), lazy: pure sync-protocol (shared with workers/sync), sync-entries, sync-engine, sync-client; sync-connection (WebSocket), sync-api, sync-stores (store adapters), sync-service, sync-dialog; pure map-math (projection, zoom: map code only) and worlds (world names, also needed by the page)
├── pwa/                 Service worker (own tsconfig), pure sw-routes/sw-cache, lazy register.ts (ADR-026)
└── telemetry/           Error buffer (initial), pure consent/batch/vitals-queue, lazy session/rum
tools/chatlog/           Offline chat log parser (CLI)
workers/                 Cloudflare Workers shops, players, history (D1 migrations), telemetry, sync (Durable Objects); each with wrangler.toml
scripts/                 Node scripts: fetch-data, history snapshot job, telemetry report, run-oxlint, PWA Vite plugin, checks
styles.css               Entry stylesheet: declares the cascade layers and imports styles/*.css into them
features/                Gherkin scenarios; steps in features/steps/*.steps.ts, shared helpers in features/steps/helpers/
tests/                   Playwright specs (*.spec.ts) and shared helpers (tests/helpers/)
docs/                    architecture.md, glossary.md, sync-protocol.md (+ examples, the game mod's contract), map-art.md (+ example index), ADRs (docs/adr/)
```

Rules:

- Pure logic (no DOM, no fetch) goes in a pure module with a unit test next to
  it. DOM code stays in the UI modules. `npm run lint:deps` enforces the
  dependency rules (library.ts and stores never import UI modules, telemetry
  never imports stores, data-loader or search, the service worker only imports
  `sw-*.ts` and constants, nothing imports `main.ts`, no cycles).
- Import from the module that defines a symbol. Do not add re-export layers;
  the folder `index.ts` files only expose a folder's public handlers. The one
  exception is a lazy entry such as `app/share-lazy.ts`, which re-exports
  several lazily used functions so they share one chunk.
- UI modules use a factory with injected dependencies:
  `createXxxHandler(deps) → handler`. `main.ts` creates them; their wiring
  lives in an `app/*-setup.ts` and they reach each other lazily through `App`.
- Shared state lives in a store class (`stores/`), exported as a singleton.
  Runtime state that is not persisted stays in its feature
  (`navigation/nav-state.ts`).
- Open a modal dialog only with `openDialog()` (`dialogs/dialog-utilities.ts`):
  initial focus, backdrop close and focus restore. Never call `showModal()`.
  Popups contain their scroll; the page is locked while a modal is open
  (`html:has(dialog:modal)` in `styles/dialog.css`): a new scrolling part of
  a dialog or menu gets `overscroll-behavior: contain`.
- Build every modal (other than the map dialogs and the Map Art viewer, a
  full-screen photo viewer) from the shared shell and
  patterns in `styles/dialog.css` and `styles/dialog-controls.css` (ADR-036;
  checklist: `.github/skills/dialog-design/SKILL.md`), so all dialogs are one
  family; a dialog's own stylesheet only adds what is its own:
  - Frame: `<dialog class="app-dialog">`; its
    stylesheet is imported into the `dialogs` layer (from a later layer its
    rules would beat the shared touch sizes). One width for every dialog,
    set once in dialog.css (`--dialog-width`, 900px: the help's two columns
    fit); a narrower screen, a phone too, gets its width less 20px. Don't
    set a width of your own. A list dialog (cart, bulk,
    flips, watchlist, rates) and the help (its tabs must not resize it) add
    `.app-dialog--tall`, which gives it the full height
    (body scrolls, header and footer fixed); a form or detail dialog stays
    content-sized.
  - Header: `.dialog-header` with one line `.dialog-title` (what it is:
    "Buy in bulk"), any context as a muted `.dialog-subtitle` inside it on
    the same line ("Elytra Mending · Unb III"), header actions (Share, the
    Flips alert's bell: an `.icon-button` with `aria-pressed`), `.dialog-close`.
    Tabs (`.dialog-tabs`/`.dialog-tab`, `aria-selected`) go in the header
    too, right after the title, so title and tabs are one line ("Shopping
    Cart · Route", "Help Table · Search · Keys"); on a phone the cart's
    Share is its icon to make room. Then a scrolling
    `.dialog-body` with `tabindex="-1" autofocus` (it takes the focus on
    opening, not the ✕).
  - Tabbed dialogs use the shared tab slide + swipe: the dialog's lazy code
    calls `attachTabSlide({ tablist, host })` (`dialogs/tab-swipe.ts`,
    through `import()`: never in the initial chunk) and keeps selecting its
    own tabs (`aria-selected`, `aria-controls` to its `role="tabpanel"`).
    The panel slides in from the tab's side (instant with reduced motion
    and in tests) and a touch swipe on the panels changes the tab; a part
    that scrolls sideways or must keep sideways drags gets `data-no-tab-swipe`.
  - Rows: `.dialog-rows` of `.dialog-row`: [`.dialog-row-lead` action]
    [`.dialog-row-main`: `.dialog-row-title` over a muted `.dialog-row-meta`]
    [`.dialog-row-figures`: `.dialog-row-figure` over a meta] [trailing
    control: stepper, button]. Remove (`.icon-button--danger`), the
    watchlist's ★ or a route stop's collected toggle leads the row, never
    next to a +. A row or main part that is a button (pick a currency, show
    a shop on the map) is a `button.dialog-row` or `button.dialog-row-main`,
    as tall as the controls.
  - Controls: one `.dialog-stepper` (`.dialog-stepper-button`,
    `.dialog-stepper-value` span or input), `.dialog-segmented` of
    `.dialog-segment` (`role="radio"`), `.dialog-chips` of `.dialog-chip`
    that wrap (never an inner scrolling box), `.dialog-button` (`--primary`,
    `--danger`), `.icon-button`, `.dialog-input`. Sizes come from
    `--dialog-control` (32px) and `--dialog-control-small` (28px, icon
    buttons and steppers on rows): compact with a mouse, all 44px on
    `(pointer: coarse)`. Don't set fixed control sizes in a dialog's own CSS.
  - Footer: `.dialog-footer`, left to right: a destructive action
    (`--danger`, e.g. Clear Cart), `.dialog-summary` (`.dialog-summary-label`
    muted over `.dialog-summary-total` bold) and the primary action
    (`--primary`, full width on a phone).
  - Text is 0.85rem, secondary text 0.75–0.8rem. Controls get line icons
    from `icon()` (`rendering/icons.ts`), not emoji.
- Tell the user something with `showToast()` (`rendering/toast.ts`).
- A trade line reads give → get (left to right); the get side is the
  stronger one. Every trade shown outside the trade table (cheaper cart,
  route stops and copied route, navigation, map, Flips, share link texts)
  says what you hand over, "→", then what you get:
  `describeTradeLine()`/`formatTradeLine()` (`trade-line.ts`, `times` for a
  stop's totals) and `tradeLineTemplate()` (`rendering/trade-line-view.ts`:
  give muted, get bold). The cart and shared cart lines are shopping lines
  instead: what you buy (bold) on the left, its price (the give side,
  muted) on the right, under the product on a phone (ADR-041).
  The trade table keeps its columns (# Item | # Cost:
  a search result sorted by item), and texts that mirror the search fields
  (Buying ← Paying: recent-search pills, the results map title) follow the
  fields, not a trade. Sentences and adverts keep the words players use
  ("Ann sells 1 Diamond for 9 Emerald", `trade-share.ts`).
- The help dialog explains every column, symbol, row action, search syntax
  and shortcut, at a glance: tabs (Table, Search, Keys), each a legend of
  rows (shared `.dialog-row` strips, 44px on touch): the caption (at most ~5
  words) on the left, the sample on the right, in its real table styling.
  When you add or change one, add or update its item in its group in
  `dialogs/help-content.ts` (and the column header's `title` in
  `rendering/table-header.ts`); draw the sample with the app's own classes
  (helpers in `dialogs/help-samples.ts`) and put any longer explanation in
  `more`, never a paragraph: its row becomes a button with a chevron that
  shows it under the row when tapped (and its tooltip). Captions start at
  one x and samples end at one x per column; two columns of lists on a wide
  panel (`HelpTab.columns`), one on a phone. A group with `layout: 'row'`
  ("A row": the table's columns) is drawn on a desktop (a wide panel and a
  mouse) as one trade row across the panel, the table's column headers
  over it and each caption under its cell with a short line up to it; on a
  touch screen it is a list like the others. Words that differ by pointer
  are `{ mouse, touch }` ("Click"/"Tap", "Right-click"/"Long press"; the
  touch text leaves out hover-only tips), shown by `(pointer: coarse)`; an
  item only a mouse can do (Ctrl-click) is `mouseOnly`.
- Poll with `createVisibilityPoller()`: it pauses while the page is hidden,
  never overlaps polls and aborts slow ones. No `setInterval` for network.
- Load what the first render does not need on demand (ADR-021): wrap the
  `import()` in `loadOnce()` (`app/load-once.ts`), prefetch it after the first
  data load if it is likely needed, and only `import type` it elsewhere (a
  static import pulls it back into the initial bundle). Until it is in, the
  UI must not act on what it cannot show (a list stays closed); a failed
  load the user waits for is told with `toastLoadFailure()`
  (`rendering/toast.ts`, or `createReportingUse()` in `app/lazy-feature.ts`)
  and tried again at the next use.
- CSS goes in the matching `styles/*.css` file (see Cascade layers below); use
  the custom properties in `styles/base.css` for colours rather than a new
  literal. The
  palette is the Pale Garden, sampled from Minecraft's pale oak blocks:
  surfaces in the log's mauve-brown bark, text in its pale top, the accent
  (`--color-accent`) in leaf sage, bad deals in eyeblossom orange; tints are `color-mix()` of a token. Colour only carries meaning: deals
  (`--color-good-deal`/`--color-bad-deal`), no stock, overworld and Nether
  coordinates (`--color-overworld` leaf green, `--color-nether` eyeblossom
  orange), stale data (`--color-warning`). Overlays on map tiles
  use `--color-map-marker` so they stand out on terrain.
- A lint rule lives in exactly one linter: `.oxlintrc.json` if oxlint gives the
  same result on this code base (type-aware typescript-eslint rules included:
  oxlint runs them with tsgolint), otherwise `eslint.config.js` (ADR-025).
- Keep files under ~400 lines and functions under ~75; split by sub-feature.

## Coding conventions

- TypeScript `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `verbatimModuleSyntax` (`import type` for types), `erasableSyntaxOnly` (no
  enums, namespaces or parameter properties: use `as const` objects),
  `noPropertyAccessFromIndexSignature` (`process.env['CI']`),
  `noImplicitOverride`, no unreachable code or unused labels.
- No `any`, `as any`, `@ts-ignore` or non-null `!`. `eslint-disable` is not
  allowed in `src/` (CI budget is 0).
- `undefined`, not `null`. `for…of`, not `.forEach()`. Template literals.
- `camelCase` functions/variables, `PascalCase` types/classes,
  `SCREAMING_SNAKE_CASE` constants, `_prefix` for unused parameters.
- JSDoc on every exported function. Max 5 parameters; use an options object.
- Magic numbers go in `constants.ts`, which is all in the initial bundle: a
  constant only lazy code uses goes in its lazy module instead (as
  `NAVIGATION` in `navigation/nav-updates.ts`).
- Non-ASCII characters in a CSS `content` string are written as escapes
  (`content: " \2713"`, not `" ✓"`): the dev server's hot reload serves
  `text/css` without a charset, which turns a raw ✓ into `âœ“`.
- **External data is `unknown` until validated** with Valibot
  (`import * as v from 'valibot'`, ADR-039), always via
  `v.safeParse(Schema, data)` with a fallback (result in `.output`), never
  `v.parse()`/`v.parser()` (`npm run lint:parse-safety`). Checks go in a
  pipe: `v.optional(v.string())`,
  `v.pipe(v.number(), v.safeInteger(), v.gtValue(0))`,
  `v.optional(v.string(), '')` (default), `v.looseObject({...})`,
  `v.strictTuple([...])`; types via `v.InferOutput<typeof Schema>`.
- **Rendering:** build DOM with lit-html `html` templates, which insert values
  as text/attributes. Use `replaceContent(container, template)` to (re)fill an
  existing element and `renderToElement(template)` for Leaflet icons and
  tooltips (`src/rendering/render.ts`); lit's `render()` for a new element you
  own. Never assign `innerHTML`/`outerHTML` or call `insertAdjacentHTML`
  (ESLint blocks it) and never use `unsafeHTML`: shop, item, owner and player
  names come from a public feed and are untrusted. Search highlighting:
  `highlightSegments()` (pure, `search/text-match.ts`) plus a `<mark>` template.
- **Trusted Types** (ADR-033): the CSP requires them. lit-html has its own
  policy; the `default` policy in `render.ts` only lets plain `div`/`span`
  markup through, for Leaflet's own `innerHTML`; never rely on it. A new
  script URL sink (`new Worker`, `serviceWorker.register`) gets a named policy
  that accepts only that URL, listed in the CSP's `trusted-types`.
- **Cascade layers** (ADR-033): `styles.css` declares `base, leaflet, layout,
  dialogs, components, mobile, overlays, test` and imports each
  `styles/*.css` file into one of them; a later layer wins whatever the
  specificity. No `@layer` blocks or unlayered imports.
- **Leaflet is loaded on demand.** Await `loadLeaflet()` (src/map/leaflet.ts)
  before creating a map; code that only runs while a map exists calls
  `leaflet()`. Remove a map with `removeMap()`, not `map.remove()`. Use
  `import type * as L from 'leaflet'` for types. Never import `leaflet` at
  runtime elsewhere, or it lands in the initial bundle.
- Test-only behaviour belongs in test fixtures, not production code (ADR-003).
  Test hooks on `globalThis` are guarded by
  `import.meta.env.DEV || import.meta.env.MODE === 'e2e'`.

## Runtime constraints

- **Map server:** the page sends no referrer (`<meta name="referrer"
  content="no-referrer">`) because the server answers 403 to a foreign
  `Referer`. Tiles have no CORS headers: `<img>` only, no `fetch`/canvas.
  Missing tiles are HTTP 200 with an empty body; the overlay is removed on
  `error`. Only request what is visible; the server is a community resource
  (ADR-009, ADR-010).
- **Workers Free plan:** 100k requests a day and 10 ms CPU per request for the
  whole account. No Worker parses shop data (ADR-027 to ADR-029). Workers
  Caching (`[cache]` in `wrangler.toml`) answers repeats per the response's
  `s-maxage`/`max-age` without running the Worker, and answers a matching
  `If-None-Match` with 304 itself, but hits still count as
  requests; anything that must not be cached answers `no-store` (streams,
  errors). Every Worker has `[observability]` (Workers Logs, sampled, ADR-040)
  and the same `compatibility_date`: when moving it, check the flags that
  turn on in between and list them in ADR-040.
- **CSP** is a `<meta>` in `index.html`. When a host in `config.json` or a
  Worker URL changes, update `connect-src`/`img-src`; `src/csp.test.ts` checks
  them. No `https:` or `*` sources.
- **Service worker** (builds only, ADR-026): answers only the app shell,
  navigations and the shop data; everything else passes through. List a new
  endpoint in `sw-routes.test.ts`. Its version is the content hash of what it
  precaches, so nothing in the bundle may depend on the commit. A page's first
  shop data request gets its stored copy at once: code that must not act on
  old data (cart links) waits for
  `dataLoader.whenFresh()` / the startup tracker, not the first render.
- **Coordinates:** nether × 8 = overworld. Normalise to overworld before any
  distance (`calculateRouteDistance`, ADR-008). Worlds:
  `'overworld' | 'the_nether' | 'the_end'`. The Dist column measures from
  `getDistanceOrigin()` (spawn, or "me" while Nearby measures from the
  player, ADR-043), never from a hard-coded 0, 0.
- **Shop data refresh** every `dataRefreshMs` (60 s) while the page is
  visible: never overlapping, 30 s timeout, and an unchanged ETag/Last-Modified
  or body skips all processing. While hidden it pauses, or runs every 5 min
  when price alerts with notifications are on. Processing runs in a worker
  (ADR-032): anything it reads from stores must be sent in `PipelineSettings`
  (sent once and again when replaced: replace the value, don't mutate it)
  and be loaded before the first processing.
  The worker has its own time limit (`SHOP_WORKER.PROCESS_TIMEOUT_MS`); a
  refresh's abort only cancels that request.
- **Admin shops:** owner `ADMIN_SHOP_OWNER` (`Server Admins`), the server's
  spawn shops. Their `stock` is a placeholder for unlimited: rank by
  `getRealStock()`, never `displayStock` (ADR-024). The shops Worker appends
  them from the mapper (`workers/shops/admin-shops.ts`: weekly, cached in KV,
  mapper URL is the `ADMIN_SHOPS_URL` secret), merged with the shops players
  reported from the game mod (`workers/shops/reported-shops.ts`, published by
  the sync Worker's `ShopReports` object into the same KV, only from the
  accounts in its `TRUSTED_SHOP_REPORTERS` secret, ADR-048); tests use
  `tests/helpers/admin-shop-mocks.ts`.
- **Full chests** (ADR-038): a shop whose sold items fill 54 slots refuses
  payment. Its trades carry `chestFull`; they stay listed (row struck through) but
  anything that counts prices (valuation, history, flips, alerts, Deals,
  Best per item) uses `isTradable()` or skips them, never `stock > 0` alone.
- **Identical trades** (ADR-045): a trade one shop lists more than once is
  merged into one in the pipeline (`mergeIdenticalRecipes()`, highest stock,
  never the sum), but only when the feed fully describes its items
  (`isFullyDescribed()`): potions, written books, map art, enchanted books
  without enchantments and the like keep a row each.
- **Hidden shops** (ADR-042) are a personal view (`hiddenShopsStore`, loaded
  on demand): the search, price alerts, flips, bulk buy and sell plans and the
  cheaper cart leave them out through
  `isHiddenTrade()` / `whenHiddenShopsKnown()` (`app/hidden-shops-setup.ts`);
  never send them to the shop data worker or let them change prices, the
  Deal % or anything shared in a URL. Device sync carries them only between
  the player's own devices.
- **Device sync** (ADR-045): a store that syncs is a collection in
  `src/sync/sync-protocol.ts` (schema and limit; the Worker bundles the same
  file, so a change there redeploys it) with an adapter in
  `sync/sync-stores.ts` (read as entries, write from entries, its change
  listener). A store must tell listeners about every change (`onChange`), and
  writing it from sync must not count as the user's change (the client's
  `isApplying()`). Keep `docs/sync-protocol.md` and its examples (validated
  by `sync-protocol.test.ts`) in step: the game mod builds against them, and
  protocol version 1 must keep working. Tokens never go in URLs or telemetry.
  The route's order (ADR-050) is computed the same way in the mod: a change
  to `routing/route-optimizer.ts`, `cart/cart-order.ts` or
  `cart/static-route.ts` needs the same change in the mod's port.
- **Map art pictures** (ADR-049) come from the game mod (`POST /map-art` of the
  sync Worker, only trusted accounts publish; linking a picture to a shop's
  item is optional; `POST /map-art/seen` adds the item frames it hangs in, `POST /map-art/bundles` the bundles of maps a trade window shows, which the rows mark even without pictures; a bundle nobody sent also takes the pictures of its name hanging near its shop) into
  the history Worker's D1, which serves the index (with every picture and
  where it hangs) and the pictures (`docs/map-art.md`); the Map Art page
  (`#map-art`) shows them over the trades; a trusted account's paired browser
  arranges, fixes or removes larger pictures by hand there (`POST`/`DELETE
  /map-art/piece`), and a mod's report never undoes that. A picture is
  the game's 16,384 map colour indices; `map-art/map-colors.ts` holds the
  game's palette (`MapColor`) and must grow with a Minecraft version that adds
  map colours. Keep `docs/map-art.md` and its example index in step: the mod
  reads them too.
- **Bundle budget:** initial JS ~42.0 kB brotli; `size-limit`
  fails CI above 42.5 kB brotli (it varies ~50 bytes per build: the lazy
  chunks' hashed names), and above 3 kB for `sw.js` (~2.3 kB). A
  module lands whole in the chunk of its static importers, whatever exports
  they use: code only lazy code needs goes in its own module (as
  `routing/route-distance.ts` beside the route optimiser), and is never
  reached through a barrel (`index.ts`) the initial code imports. Prefer
  small in-house code over new runtime dependencies, and load features on
  demand (ADR-021). Line icons used only by lazy code (watchlist, row menu)
  go in `rendering/icons-extra.ts`, not `icons.ts`, so their path data stays
  out of the initial chunk. The shop map and live navigation are one lazy
  chunk (`app/maps-lazy.ts`): reach them through `app.shopMapDialog` and
  `app.navigation`, never import `map/` or `navigation/` handlers statically
  (pure helpers are fine: `map/worlds.ts` from anywhere, `map/map-math.ts`
  only from code that loads with a map, so it stays out of the initial chunk). The Deal % is
  calculated in the shop data worker; the page only looks it up
  (`search/deviation.ts`), so keep valuation maths out of the page: the exchange rates dialog restores the valuation from the price
  tables (`restoreValuation()`) only when it opens.
- Thresholds live in `constants.ts` or, when only lazy code uses them, in
  their module, e.g. `ARRIVAL_DISTANCE` and `ARRIVAL_DWELL_MS`
  (`routing/navigation-helpers.ts`: a stop is reached after 5 s within 4
  blocks, the same in the game mod). Search input is debounced to one search per
  animation frame. Player positions come from the stream, with polling every
  `squaremap.playerRefreshMs` as the fallback.

## Testing

| Code under test | Test | Location |
|-----------------|------|----------|
| Pure function | Vitest unit test | `src/**/x.test.ts` next to `x.ts` (also `tools/`, `scripts/`) |
| Broad input domains | fast-check property test | `src/library.property.test.ts` |
| Worker | Vitest with stubbed `fetch`; D1 via `tests/helpers/d1-stub.ts` (node:sqlite); Durable Objects via `tests/helpers/sync-worker-stub.ts` | `workers/*/index.test.ts` |
| User-visible behaviour | Gherkin scenario + steps | `features/*.feature`, `features/steps/` |
| Layout/CSS invariants, perf, request budgets | Playwright spec | `tests/*.spec.ts` |
| Service worker | Playwright spec on a preview build | `tests/pwa.spec.ts` (`npm run test:e2e:pwa`) |

- Unit tests run in Node without a DOM: keep logic testable as pure functions.
- Specs import `test` from `tests/helpers/global-setup.ts`; step files import
  `Given/When/Then` from `features/steps/fixtures.ts`. Both disable animations
  (`tests/helpers/disable-animations.ts`) and mock the optional Workers
  (`default-endpoint-mocks.ts`: player stream 404, empty history (no points,
  trends or new trades), telemetry
  204 recorded in the `telemetryBeacons` fixture); a route a test registers
  later wins. App setup: `tests/helpers/app.ts` (`mockShopData`, `openApp`,
  `waitForTrades`). Features that load on demand after the rows show (the
  history updates, maps) take a moment: wait for their effects, never assume
  them at once.
- Never hit real endpoints. Mock with `page.route` using the patterns in
  `tests/helpers/endpoints.ts`; config via `mockConfigRoute()` in
  `tests/helpers/test-config.ts` (pass `historyUrl`/`telemetryUrl` to enable
  those features); players via `tests/helpers/player-mocks.ts`
  (`mockPlayerStream()` for SSE); tiles via `tests/helpers/tile-map-mocks.ts`;
  device sync via the `syncServer` fixture (`tests/helpers/sync-server-mock.ts`:
  the real sync Worker in the test process, shared by `page` and the `phone`
  fixture, a second browser context, and a scripted game mod).
- Never sleep: `waitForTimeout` is a lint error in `tests/` and `features/`.
  Wait for conditions (`expect(...).toBeVisible()`, `expect.poll`). For
  timers, `page.clock.install()` before the page loads, then the
  "N seconds pass" step. Transitions are off in tests (ADR-003), but what
  code changes in an animation frame (the virtual list) settles a frame
  late: poll layout. Maps
  appear after Leaflet loads: poll for `__leafletMap`/`__navMap`.
- The main E2E config blocks service workers. To make a lazy chunk fail, abort
  it with a regex matching both the dev `.ts` and the built `-<hash>.js` URL.
- Coverage thresholds (`vitest.config.js`) apply to pure modules; DOM modules
  are covered by the browser tests. Mutation testing (Stryker) runs weekly and
  on PRs touching pure modules (`stryker.config.mjs`).

## Debugging

```js
localStorage.debug = 'app:*';            // all: app:navigation, app:playerpoll, app:map, app:tiles, app:interpolation
localStorage.debug = 'app:*,-app:tiles'; // all but tiles
delete localStorage.debug;
```

Reload after changing it; enable the "Verbose" console level. Every build
exposes `__cartStore`, `__favoritesStore`, `__leafletMap` and `__navMap` on
`globalThis`. The dev server and `--mode e2e` builds also expose
`refreshShopData()`, `__showToast`, `__currentPlayerPosition` and the nav map
state (`__navMapWorld`, `__navMapCenterTileX/Z`, `__navCurrentRoute`,
`__navCurrentWorldRoute`); see `src/test-globals.d.ts`.

## Git

- Branches: `main` (production), `develop`, `feature/*`, `fix/*`, `chore/*`.
  CI uploads the tested `dist/`, and `deploy.yml` publishes that artifact to
  Pages without rebuilding. `deploy-workers.yml` deploys changed Workers
  (skipped without the Cloudflare secrets, see README). CodeQL and dependency
  review run on pull requests.
- Conventional commits, enforced by commitlint. Types: `feat`, `fix`, `perf`,
  `refactor`, `test`, `docs`, `chore`, `ci`, `style`, `revert` (no `build`).
  Header up to 100 characters, body lines under 100; explain why, not what.
- Worktrees share one stash: use WIP commits on your branch, not `git stash`.

## Documentation

- `docs/architecture.md`: module map, data flow, PWA, players stream, price
  history, telemetry, maps and tiles, persistence, lazy chunks.
- `docs/glossary.md`: domain terms (deviation, independent shops, stored copy, …).
- `docs/adr/`: decisions. Read the relevant ADR before changing an established
  pattern, and add an ADR (next free number) for a new one:
  - Data and prices: 001 price aggregation, 018 deviation model, 019 exchange
    rates, 024 admin shops, 029 price history, 030 watchlist alerts, 032 shop
    data worker, 034 new trades in the last 24 hours, 035 watchlist drop
    alerts, 037 price graph and Deal % across currencies, 038 full chests,
    044 flip alert and flip cards, 045 identical trades in one shop,
    046 shop deals for the game mod, 047 trade chains, 048 server shops
    reported from the game, 049 map art pictures from the game (§14 the Similar order, §15 groups made by hand)
  - Search and UI: 007 virtual scrolling and grid keyboard access, 023 lenses
    and scopes, 031 share links, 036 dialog shell and patterns, 041 bulk buy and sell planner and
    cheaper cart, 042 exclusions and hidden shops, 043 Nearby filter,
    distance from me and the results map
  - Maps and navigation: 004 route optimisation, 050 route modes (dynamic and static, shared with the game mod), 008 nether coordinates,
    009 tiles from the map server, 010 map server requests, 011 player
    interpolation, 027 player stream
  - Platform and tooling: 002 BDD tests, 003 animations off in tests,
    005 class-based stores, 006 zod (superseded by 039), 021 lean dependencies
    and lazy chunks, 022 agent feedback loop, 025 tiered tooling, 026 PWA,
    028 real-user monitoring, 033 cascade layers and Trusted Types,
    039 Valibot for runtime validation, 040 Workers edge caching,
    compatibility date and logs, 045 device sync (accounts without login,
    Durable Objects, the game mod's protocol)
