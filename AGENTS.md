# AGENTS.md

Guide for AI agents (and humans) working on this repository. This project is built and maintained by
AI agents, so this file is the single source of truth for conventions. Keep it accurate: when you
change a convention, a command or the structure, update this file in the same change. It holds
rules, commands and the module map; feature narratives live in the ADRs and `docs/`, and workflows
in the skills (`.github/skills/`).

## Project

Minecraft shop trade viewer for the PeacefulVanilla server: search ~7k shop trades, judge deals
(deviation from the median price), plan a shopping route, navigate it live on the server's map,
watch prices and share carts. Static site (Vite, installable PWA) deployed to GitHub Pages; data
comes from Cloudflare Workers (`workers/`) and the map server:

| Data | Source | Config (`public/config.json`) |
|------|--------|--------|
| Shop trades | `workers/shops` (`pvc-shops`): proxies `…/shops/data.json` with CORS, ETag/304, and appends the admin shops from the mapper (ADR-024) and the ones reported from the game mod (ADR-048); edge-cached up to 15 s (`s-maxage`, ADR-040) | `dataUrl`, `dataRefreshMs` |
| Live players | `workers/players` (`pvc-players`): `…/maps/tiles/players.json`; `GET /stream` pushes changes as SSE (ADR-027); JSON list edge-cached 1 s, stream never (ADR-040) | `VITE_PLAYERS_URL` (default in `src/map/players.ts`), `squaremap.playerRefreshMs` |
| Price history, new trades, smoothed market prices, shop deals for the game mod, map art pictures, collectables the mod saw | `workers/history` (`pvc-history`): read-only D1 API, written hourly by `scripts/history-snapshot.ts` (ADR-029, ADR-034, ADR-046: `docs/shop-deals.md`, ADR-069); map art and collectables written by the sync Worker (ADR-049: `docs/map-art.md`; ADR-057), map art's colour signatures by the snapshot job | `historyUrl` (optional: unset hides it) |
| Telemetry | `workers/telemetry` (`pvc-telemetry`): `POST /collect` into Analytics Engine (ADR-028) | `telemetryUrl` (optional: unset sends nothing) |
| Device sync | `workers/sync` (`pvc-sync`): a SQLite Durable Object per account, WebSocket per device, pairing codes (ADR-045, protocol in `docs/sync-protocol.md`) | `syncUrl` (optional: unset hides Sync) |
| Map tiles | Loaded by the browser straight from the map server as `<img>` | `squaremap.baseUrl` |

Static data sits next to the config in `public/` (`core_currencies.json`, `block_conversions.json`,
`trade_conversions.json`, and `item-textures.json`: where the Collectables view finds each item
texture in Mojang's client jar, ADR-057); `analysis.*` tunes the valuation. Each file is validated with its schema
(`app-config.ts`, `valuation/block-conversions.ts`, `data-loader/mapping-rules.ts`,
`collectables/texture-index.ts`). On `localhost`
the app reads `public/data.json` instead of `dataUrl` (`npm run fetch-data` downloads it).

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
| `npm run lint:size` | File and function size ratchet: 400 lines a file, 75 a function (specs 200 a test, other tests exempt); today's offenders in `.size-baseline.json`, which may only shrink (ADR-052) |
| `npm run lint:tests` | Test-presence ratchet: a non-UI src/workers module without a sibling `.test.ts` fails unless listed in `scripts/test-presence-baseline.json` (shrink only, ADR-053) |
| `npm run lint:scenarios` | Honest scenarios (`scripts/scenario-checks.ts`): a step definition that ignores a parameter (`_name`) or does nothing fails; every feature file needs an `@error`, `@touch` and `@keyboard` scenario, or a feature tag `@no-touch` (`-keyboard`, `-error`) with a comment `# @no-touch: <reason>` above `Feature:`, unless listed in `scripts/scenario-tags-baseline.json` (shrink only: `lint:scenarios:baseline`); `lint:scenarios:unused` (in `check`) also fails on a step no scenario uses |
| `npm run lint:size:baseline` / `lint:deps:baseline` | Shrink a baseline after a fix (lowers or drops entries; never adds) |
| `npm run check:fast` | Push gate (~8 s): typecheck, unit tests, oxlint, stylelint, htmlhint, file names, parse safety, file sizes, test presence, scenario checks |
| `npm run check` | Full gate, in parallel: typecheck, all linters, knip, file names, lockfile (also: CI's Playwright image tag equals the installed `@playwright/test`), dependency rules (src, tools, workers, scripts, with a known-violations baseline), parse safety, file sizes, test presence, scenario checks with unused steps, coverage |
| `npm run contracts:generate` | Write `docs/contracts` (JSON Schemas, `constants.json`, route vectors) from `src/contracts` and the route code; commit the result (ADR-051) |
| `npm run test:e2e` | Playwright-BDD scenarios + Playwright specs on the dev server; `E2E_PREVIEW=1` tests a `--mode e2e` build in `vite preview` (CI does) |
| `npm run test:e2e:pwa` | Service worker tests against a preview build (`playwright.pwa.config.ts`) |
| `npm run build` | Production build to `dist/`, including `sw.js` |
| `npm run size` | Bundle size budgets (`size-limit`, after a build) |
| `npm run telemetry:report [days]` | Vitals and errors from Analytics Engine (`CLOUDFLARE_ACCOUNT_ID`, `CF_ANALYTICS_TOKEN`) |
| `npm run usage:report [-- YYYY-MM-DD]` | Cloudflare Free plan usage of one UTC day (default yesterday) against the limits (`CLOUDFLARE_ACCOUNT_ID`, `CF_ANALYTICS_TOKEN` with Account Analytics: Read); run daily by `usage-report.yml`, which opens the `usage` issue above 60 % (ADR-054) |
| `npx tsx tools/chatlog/run-parser.ts [file]` | Offline chat log parser |
| `npx tsx scripts/generate-item-textures.ts [version]` | Write `public/item-textures.json` from Mojang's client jar (downloaded once into `node_modules/.cache`); run it when the server moves to another Minecraft version (ADR-057) |

- Worktrees side by side: `PORT=5199 npm run test:e2e` starts its own server (Playwright otherwise
  reuses whatever runs on 5173, maybe another checkout; preview mode never reuses one). Within one
  checkout Vite allows a single dev server ("Found another Vite dev process"): set `PORT` to the
  port it names, so Playwright reuses it, rather than `--bypass-lock`.
- Windows: a `--grep` containing `|` runs as `node node_modules/@playwright/test/cli.js test …`;
  PowerShell 5.1's `curl.exe -H "If-None-Match: $etag"` drops the tag's quotes: escape them as `\"`,
  check with `curl -v` (ADR-040). Where Smart App Control blocks `tsgolint.exe` or oxc-parser's
  native binding, `run-oxlint.ts` and `run-knip.ts` say so and fall back (ADR-025; the wasm binding
  must equal oxc-parser exactly: `lint:lockfile` prints the `npm install -D -E` to run). Where it
  blocks oxc-resolver's, `run-knip.ts` fetches its WebAssembly build once per version into
  `node_modules/.cache` and preloads `knip-wasi-resolver.ts` into knip to give it usable paths.
- Typed lint reports unresolved types after a merge or branch switch: delete
  `node_modules/.cache/eslint`.

Feedback tiers (ADR-025):

| When | Runs |
|------|------|
| pre-commit (lint-staged) | oxlint `--fix`, cached ESLint `--fix`, stylelint, htmlhint on staged files; `vitest related` for staged src/tools/workers files |
| pre-push | `npm run check:fast` (includes `lint:size`, `lint:tests` and `lint:scenarios`) |
| CI, and **before you finish a change** | `npm run check`, plus `npm run test:e2e` when UI behaviour changed (`test:e2e:pwa` for service worker changes) |

Do not bypass the hooks with `--no-verify`; fix the failure.

## Definition of done for a feature

Workflow: `.github/skills/new-feature/SKILL.md`.

- [ ] Pure logic in pure modules, each with a unit test next to it.
- [ ] At least one scenario each for the happy path, an error, touch and keyboard, tagged `@error`,
      `@touch` (which runs it on an emulated touch screen) and `@keyboard` (`npm run lint:scenarios`);
      a feature with no such aspect says so: `@no-touch` on the feature, with `# @no-touch: <reason>`.
- [ ] A help entry for anything the user sees (column, symbol, row action, search syntax, shortcut).
- [ ] An ADR when the pattern is new; architecture and glossary updated.
- [ ] A contract change in both repositories: `npm run contracts:generate` here; on `main` the
      mod's copies and `contract.ref` come as a PR from `mod-contract.yml`, the port by hand
      (`.github/skills/contract-change/SKILL.md`).
- [ ] Ratchets never grow (size, test presence, scenario tags, dependency baselines; bundle budgets only with a
      reason in the commit).
- [ ] `npm run check` green, plus the E2E tests of what changed.

## Where code goes

```
src/
├── main.ts              Composition root: creates the handlers in order, calls the app/ setup
├── views/               Pure: the views over one search (ADR-058): view ids and their address, the tabs' keys, the Map tab's count, the galleries' In shops / Placed / All check and the segmented control's options (views.ts); when the top bar shows (top-bar.ts); when the Map view's map fits its results or stays where it looks (map-draw.ts, ADR-061); wired by app/views-setup.ts (the tabs) and app/map-view-setup.ts (the Map view)
├── app/                 Feature wiring sharing one App object (app.ts): *-setup.ts (views-setup: the view tabs and their address, ADR-058; map-view-setup: the Map view), lazy loaders, load-once.ts; the parts of createQuickSearch (search-field-menus, scope-reactions, scope-pill-row, item-search, search-suggestions, field-menu-host)
├── app-config.ts        Config schema, type and defaults (config.json)
├── contracts/           Pure contracts shared with the Workers, the scripts and the game mod (ADR-051): sync-messages, sync-values, sync-devices, sync-tokens, limits (SYNC_LIMITS, RATE_LIMITS, MAP_ART_PACING), route (arrival), reported-shops, server-items (SERVER_ITEM_RULES, serverItemReasons: zero-dep, also used by search lenses), collectables (POST and GET /collectables), map-art-reports, map-art-piece-key, map-art-index (the index schema), map-colors (the game's palette, picture checks, inflate), shop-deals, primitives; they import only valibot and each other; docs/contracts is generated from them
├── constants/           Pure constants the initial code uses, by concern: storage-keys, selectors (CSS classes, selectors, dialog IDs), game (worlds, admin owner, chat limit), thresholds, history-snapshot, pwa
├── types.ts             Shared shop and trade primitives (Item, Trade, Recipe, Shop, ItemSchema); a domain's own types and schemas live with their owner
├── library.ts           Pure: trade processing (mapping rules, shulker contents, location)
├── chest-space.ts       Pure: full chests deduced from stock, isTradable() (ADR-038)
├── identical-trades.ts  Pure: merges the trades a shop lists twice, when the feed fully describes them (ADR-045)
├── trade-key.ts         Pure: getTradeKey(), the stable identity of a trade
├── load-cache.ts        Pure: LoadCache, data loaded once by key whose failures are forgotten (ADR-067 §4)
├── trade-cost.ts        Pure: cost parts and text
├── trade-line.ts        Pure: a trade as one line, give → get (drawn by rendering/trade-line-view.ts)
├── trade-share.ts       Pure: coordinates, chat sentence, advert text for selected trades
├── wiki-link.ts         Pure: Minecraft Wiki links, and the items of a trade the row menu lists (shulker contents)
├── debug.ts             Namespaced debug loggers (see Debugging)
├── formatting.ts        Pure: formatName(), formatQuantity()
├── item-facts.ts        Pure: size/world facts from lore, lore cleaning, cosmetic enchantments
├── named-items.ts       Pure: currencies and claim blocks known by type + name (their lens, and priced under their name; any other renamed item is "Dirt “Diamond”", ADR-018)
├── enchantments.ts      Pure: an item's real enchantments, their names, short labels and search text
├── tile-coords.ts       Pure tile coordinate maths (single source of truth)
├── valuation/           Pure: buildValuation, valuation-settings.ts (the settings every valuation function takes), valuation-model.ts (restoreValuation), trade-input.ts (toValuationInput, valueItemStack: only the shop data pipeline), market-price.ts (stock-weighted reasonablePrice and 30-day EMA smoothing, ADR-069), rates (currency graph; rate-calculator.ts: the exchange rates dialog's calculator, ADR-019), price graph and yardsticks (ADR-037), flips and flip-story.ts (a flip as one trip with totals in one unit, ADR-044), flip-groups.ts (the same deal at several pairs of places as one card), bargains.ts (the cheapest offer far below the other owners' median, valued in emeralds, ADR-059), trade chains (chains.ts: the beam search; chain-model.ts: the chain and its trade graph; chain-ranking.ts: scores and variants; ADR-047; chain-scan.ts: every start and budget, ranked by profit; chain-lookups.ts: the start currencies), item identity (item-identity.ts: what an item is priced under; item-names.ts: what it is called and shown as), block-conversions.ts, market summary
├── routing/             Pure: distances (route-distance.ts, initial), route-stop.ts, route optimisation (nearest neighbour + 2-opt) and navigation helpers (lazy)
├── interpolation/       Pure: player position spring-damper maths
├── polling/             Pure: createVisibilityPoller()
├── search/              Pure: query, text-match, enchant-match, trade-filter, sort-results, deviation (page lookup) and deviation-calculator (worker), shop-filter, lenses, biomes, scope, scope-sides (scope lens/biome parts for lazy code), price-change, recent-searches, exclusion (`-term`), hidden-shops (+ hide-shop for lazy code), nearby (+ nearby-origin, lazy), shop-suggestions (the Buying menu's shop/owner suggestions, lazy with the field menu), shop-summary (the shop map's summaries, via app/maps-lazy.ts); search-sort.ts (DOM) running the pure result-filters (place, trade filters, results, Best per item), empty-results-hints and sort-state
├── stores/              Class-based state stores with localStorage persistence (ADR-005): navigation-store (settings: player, mode, view world), route-progress-store (stops collected, current stop; synced), route-plan-store (route mode), valuation-settings.ts (getValuationSettings()); obsolete-storage.ts deletes the keys of removed features on load
├── data-loader/         Fetches and refreshes shop data; processes it in a module worker (shop-data.worker.ts, ADR-032); mapping-rules.ts (trade_conversions.json schema); new-trade-keys.ts (pure, ADR-034)
├── rendering/           render.ts (lit helpers, Trusted Types default policy), icons.ts (line icons), segmented-view.ts (the views' segmented control), top-bar-view.ts (the search, and a gallery's bar under it: away on scroll-down, back on scroll-up), trade table (trade-renderer, trade-renderer-selection.ts), virtual-list.ts (+ virtual-list-focus.ts: lazy roving tab stop and Home/End keys, ADR-007), toast, context menu
├── quick-search/        Field menus (menu-model.ts pure; lazy-autocomplete.ts (initial) in front of the lazy autocomplete chunk: autocomplete, menu-view, menu-keys, menu-listbox, menu-accept, menu-backdrop via app/search-menu-lazy.ts (wired in app/quick-search-chunks.ts); lazy: field-menu (sections filter-menu, biome-menu, shop-menu; host types in field-menu-deps.ts) + price-change-menu via lazy-field-menu.ts, menu-list, recent-menu, exclude-menu), scope pills (lazy, IDs in submenu-ids.ts; the pills of a scope in scope-pill-specs.ts, pure), URL sync
├── dialogs/             openDialog(), Exchange rates and Opportunities dialogs (rates-flips-dialogs, each with its own header button; rates-panel: the calculator, an amount of one currency in every other; the Opportunities tabs: bargains-panel (ADR-059), flips-panel (round trips), chains-panel; flip-alert-toggle: the alert's bell in the Opportunities header), trade details, help (lazy; its legend is data in help-content.ts), copy-dialog (copyText(): every copy, and the dialog to copy by hand when the browser refuses; with the lazy code that copies), the tabs' slide and swipe (tab-swipe.ts, lazy; its gesture rules pure in tab-swipe-gesture.ts)
├── cart/                Cart dialog, cart-item.ts (pure), shopping list (pure), route and timeline (modes, ADR-050: dynamic or static, static-route.ts pure; the mode in stores/route-plan-store.ts, synced with the game mod), route copy (route-text.ts pure), removal undo (cart-restore.ts pure, cart-undo lazy), share links (share-*.ts, cart-share, import dialog)
├── bulk/                Bulk buy and sell planner (ADR-041): pure bulk-item, bulk-rates, bulk-piles, bulk-lots (what both planners share: a need in base units, lots, money over goods, totals), bulk-plan (list of needs → plan), bulk-sell (amount → buyers), bulk-variants (the items a search names), bulk-summary and bulk-sell-summary (the dialog's texts), cheaper-cart (cart → cheaper swaps) and cheaper-cart-summary (the notice's texts); lazy dialog (opened from the search fields' bulk buttons), item picker, amount controls and plan views
├── favorites/           Watchlist (dialog lazy; favorite-item.ts pure: the watchlist entry) and price alerts (price-alerts.ts pure, notifier lazy); flip alert text and identity (flip-alerts.ts pure, ADR-044), shared hidden-tab refresh
├── bookmarks/           Personal bookmarks (bookmark-item.ts pure: model, distinctive emissive colour picker; bookmarks-ui-view.ts initial badge/opener, bookmarks-dialog.ts lazy Add/Edit/list with enable/disable toggle)
├── history/             Price history: client (and its cache lifetime), rate-history-client (currency-graph rate history, ADR-069), pure trend (price-trend.ts, with HISTORY) and sparkline maths, lazy view; lazy trends and new-trades clients (snapshot-updates.ts)
├── map-art/             Map art pictures from the game and the Map Art view (ADR-049, ADR-058; docs/architecture.md "Map art pictures"): pure map-art-index (lookup, the page's pictures with their places and sales; its schema and the palette are in contracts/), map-art-sales (a picture's search in the Trades view and what it lists), map-art-signature, -similarity, -seriation and -grouping (the photos' order by colour), map-art-twins and map-art-stacks (near copies, pixel by pixel, stacked as one photo), map-art-arrange-model and map-art-page-state; map-art-marks (initial: the rows' icon state and opener); lazy client, rows (the view's tab and count; show the view through an opener they are given: map-art-page-loader.ts), view (trade details), page (wiring, its frame and loading placeholders in map-art-page-view.ts), cards (drawn a batch at a time by map-art-batches-view.ts; canvases painted by map-art-placed-view.ts, which also gives the Map view's Art layer its pictures), viewer (and map-art-differences-view: a copy with its differences marked), group-edit and stack-view (Arrange mode), arrange (dialog, its templates in map-art-arrange-view.ts, mode and api)
├── navigation/          Live navigation: nav-state, nav-session (one navigation's own state, new at each start, ended at End route: ADR-065 §5), nav map (+tiles, route layers, stop markers kept by stop, the line to the next stop: one per map, starting at the player marker as it glides, player marker; ADR-065), player poll, updates, arrival (nav-arrival: the 5 s dwell, unticked stops held, ADR-050), shop tooltip; lazy nav-game-extras (the game mod's travel icon and looked-at shop)
├── collectables/        The Collectables view at #collectables (ADR-057, ADR-058): pure collectable-items (the server's own items in the trades, the mapping rules undone, merged with what the game mods saw), collectable-groups (the page's groups: GCU Union, vouchers, currency, gear …, first match wins), collectables-page-state (the search's All seen / In shops, kinds, order), minecraft-text (§ codes), texture-index (public/item-textures.json: an item's textures in Mojang's jar), jar-entry (zip offsets, shared with the generator script); lazy page-loader (its tab and the tab's count), collectable-sources-loader (mapping rules and what the mods saw, loaded once), page, page-view, item-icon-view (flat layers, CSS cubes, glint), texture-loader (Range requests, mirror fallback, Cache Storage)
├── map/                 leaflet.ts, shop map dialog (+session, tiles, markers, players, info) and results map (result-shops, results-map), tile pyramid, player feed (ADR-027) with the game mod's reported positions (player-presence.ts), my-position tracker (lazy, ADR-043), the Map view's Layers menu (map-layers-view.ts; pure map-layers: the layers and where a gallery's item goes, ADR-058 §2a); map-camera (the app's moves and the user's, ADR-065); pure map-math (projection, zoom: map code only) and worlds (world names, also needed by the page)
├── sync/                Device sync (ADR-045), lazy: pure sync-entries, sync-engine, sync-client, sync-dialog-state (the dialog's pairing code with the timer that ends it, and its device list, ADR-068); sync-connection (WebSocket), sync-api, sync-stores (store adapters), sync-service, sync-dialog
├── pwa/                 Service worker (own tsconfig), pure sw-routes/sw-cache, lazy register.ts (ADR-026)
└── telemetry/           Error buffer (initial), pure consent/batch/vitals-queue, lazy session/rum
tools/chatlog/           Offline chat log parser (CLI)
workers/                 Cloudflare Workers shops, players, history (D1 migrations), telemetry, sync (Durable Objects); each with wrangler.toml; workers/shared: HTTP helpers and route table (ADR-055)
scripts/                 Node scripts: fetch-data, history snapshot job, pipeline/ (pipeline settings from public/), item textures (generate-item-textures.ts, item-textures/: the jar's item models, ADR-057), telemetry report, usage report (usage-report.ts, usage-report/), contract generation (generate-contract-schemas.ts, contracts/), the contract's copy to the game mod (copy-contract.ts, contracts/contract-copies.ts; ADR-056), map art rollback (unpublish-map-art.ts), ratchets (check-size-baseline, check-test-presence, test-convention.ts, check-scenarios with scenario-checks.ts: honest steps and the scenario tags), run-oxlint, PWA Vite plugin, checks (check-playwright-image: CI's Playwright image tag)
styles.css               Entry stylesheet: declares the cascade layers and imports styles/*.css into them
features/                Gherkin scenarios; steps in features/steps/*.steps.ts, shared helpers in features/steps/helpers/
tests/                   Playwright specs (*.spec.ts) and shared helpers (tests/helpers/)
docs/                    architecture.md, glossary.md, sync-protocol.md (+ examples, the game mod's contract), shop-deals.md, map-art.md (+ example index), contracts/ (generated JSON Schemas, constants.json, route vectors), ADRs (docs/adr/)
```

## Rules

- Pure logic (no DOM, no fetch, no stores: settings come in as parameters) goes in a pure module
  with a unit test next to it; DOM code stays in UI modules. `npm run lint:deps` enforces the
  dependency rules on src, tools, workers and scripts (`.dependency-cruiser.cjs`, every rule in
  ADR-052): pure code reaches no UI code or stores, workers and scripts reach no UI code or stores,
  workers import from `src/` only `src/contracts` and the pure modules the rule lists, contracts
  import only valibot and each other, the UI of map-art, bulk and sync only through its entries or
  `import()`, no cycles. A new pure file in a mixed folder goes in `MIXED_FOLDERS`; known violations
  only shrink.
- Import from the module that defines a symbol; no re-export layers. Folder `index.ts` files only
  expose a folder's public handlers; a lazy entry (`app/share-lazy.ts`) may re-export what lazy code
  uses, to share a chunk.
- UI modules use a factory with injected dependencies: `createXxxHandler(deps) → handler`. `main.ts`
  creates them; their wiring lives in an `app/*-setup.ts` and they reach each other lazily through
  `App`. Shared state lives in a store class (`stores/`), exported as a singleton; runtime state
  that is not persisted stays in its feature (`navigation/nav-state.ts`).
- Open a modal only with `openDialog()` (`dialogs/dialog-utilities.ts`: initial focus, backdrop
  close, focus restore), never `showModal()`. A modal that gives way to another and opens again
  after it (the cart under a route stop's map) closes with `giveWay()`: it comes back with the
  focus where it was; whatever closes gives the focus back with `giveFocusBack()`
  (`rendering/focus-back.ts`), never `.focus()` (ADR-063, ADR-066 §7). The page is locked while a modal is open, and
  while a layer marked `data-locks-page` shows (an open field menu's backdrop; `base.css`): a new
  scrolling part of a dialog or menu gets `overscroll-behavior: contain`. (The Map and Route views
  show their dialog in the page with `showInPage()`, not as a modal: the focus stays where it was.)
- Another way to show the search's results is a view, not a page or a header button (ADR-058):
  a tab in `index.html`'s `.view-tabs`, its id in `VIEWS` (`views/views.ts`), a panel in place of
  the trade table and never wider than it, enabled through `app.views.enable()` with a
  `ViewHandler` (show, hide, searched) and counted through `app.views.setCounter()`. It reads the
  search's results (`app.renderer.getResults()`) and fields (`readSearchFields()`), and a
  gallery's filter is In shops / Placed / All (`createShownCheck`, `SHOW_OPTIONS`), and a gallery gives the Map view a layer of its items (`ViewHandler.mapLayer`, chosen in its Layers menu). A view that
  exists only while something runs (the Route view, while navigating) is transient
  (`isTransientView`): its tab is hidden until enabled, and `app.views.disable()` removes it.
  A gallery draws again in place (ADR-064): lit renders its frame and body (messages too, never
  `replaceContent`), its items keyed (`repeat`) so a drawn one stays drawn, no state changed by
  hand; the same question (`galleryQuestion`) keeps the player's place, a new one starts at the top.
- The Map view's map is made once per world while it shows: anything else it shows (a layer, a
  refresh, a search) changes in place through `MapSession.show`, never by a new map session, and
  it moves only when the player's search finds other shops (`views/map-draw.ts`) or they ask for
  it (Show all, a row's shop) (ADR-061).
- Build every modal (other than the map dialogs and the full-screen Map Art viewer) from the shared
  shell in `styles/dialog.css` and `styles/dialog-controls.css` (ADR-036), as
  `.github/skills/dialog-design/SKILL.md` says: one family. Its stylesheet goes in the `dialogs`
  layer and adds only what is its own (no width or fixed control sizes).
- Tell the user something with `showToast()` (`rendering/toast.ts`).
- Copy text for the player with `copyText()` (`dialogs/copy-dialog.ts`, ADR-031 §5a), never
  `navigator.clipboard` (lint forbids it): when the browser refuses, it shows the text selected in
  a dialog to copy by hand, and a menu that copies closes first through its `beforeFallback`.
- History entries: push and replace them with `history.pushState`/`replaceState` as usual;
  `app/scroll-memory.ts` gives every entry an id and its scroll place, and the views put the place
  back on Back and Forward (ADR-058 §4). Never scroll on `popstate` yourself, and keep a step the
  player takes as one entry (`urlSync.joinTopEntry`, `startStep`); `features/back.feature` walks
  the routes. A modal the player opens to look at something (the Map Art viewer)
  is a history entry through `createModalHistory()` (`app/modal-history.ts`, ADR-063): its ✕,
  Escape and backdrop call its `dismiss`, never `dialog.close()`; opened with a step that made
  its entry, it joins that entry. Give the focus back with `giveFocusBack()`
  (`rendering/focus-back.ts`), so it is drawn without a ring.
- A trade shown outside the trade table reads give → get, the get side the stronger one:
  `describeTradeLine()`/`formatTradeLine()` (`trade-line.ts`), `tradeLineTemplate()`
  (`rendering/trade-line-view.ts`). Cart lines are shopping lines (product left, price right,
  ADR-041); the exceptions are in the dialog-design skill.
- The help dialog explains every column, symbol, row action, search syntax and shortcut: add or
  update its item in `dialogs/help-content.ts` (and the column header's `title` in
  `rendering/table-header.ts`), as "The help dialog" in the new-feature skill says. Every button
  of the header is in its "Buttons" group, drawn with the button's own icon, with what its
  right-click menu does (`help.feature` checks the icons).
- Poll with `createVisibilityPoller()`: it pauses while the page is hidden, never overlaps polls and
  aborts slow ones. No `setInterval` for network.
- Load what the first render does not need on demand (ADR-021): wrap the `import()` in `loadOnce()`
  (`app/load-once.ts`), prefetch it after the first data load if it is likely needed, and only
  `import type` it elsewhere. Until it is in, the UI must not act on what it cannot show; a failed
  load the user waits for is told with `toastLoadFailure()` (`rendering/toast.ts`, or
  `createReportingUse()` in `app/lazy-feature.ts`) and tried again at the next use. Data loaded
  once and shared (an index, pictures, textures) goes through `LoadCache` (`src/load-cache.ts`),
  which forgets a failure so the next look loads again, never a promise kept in a module
  variable; a view or dialog that tells a failed load offers Try again there (ADR-067).
- CSS goes in the matching `styles/*.css` file and layer. Colours come from the tokens in
  `styles/base.css` (the Pale Garden palette, described there; tints are `color-mix()` of a token),
  never a new literal. Colour only carries meaning: deals, no stock, overworld and Nether
  coordinates, stale data; overlays on map tiles use `--color-map-marker`.
- Sticky bars (the search, a gallery's bar and titles, ADR-060): their heights are measured by
  `ResizeObserver` (`rendering/top-bar-view.ts`), never per scroll; what scrolls under them keeps
  clear with its own `scroll-margin-top` (`--page-clearance`), never `scroll-padding` on the
  window, which would scroll the page to the bars' own controls; a bar's background is a layer
  sliding with it, not a "stuck" state; a scroll the page makes as it changes height never moves
  the bar (`followScroll(…, resized)`); a gallery spaces its groups between them, none above the first.
- Touch sizes follow the pointer (`@media (pointer: coarse)`), never the window's width
  (ADR-062): a phone on its side and a tablet are touch screens too. A control a finger hits is
  `--touch-target` tall, or takes the class `touch-reach` (an invisible extension; in a row its
  container sets `--touch-reach-x` to half the gap). Fields need nothing: `base.css` gives every
  field 16px text on touch (iOS zooms in on a smaller one).
- A lint rule lives in exactly one linter: `.oxlintrc.json` if oxlint gives the same result here
  (type-aware rules included, through tsgolint), otherwise `eslint.config.js` (ADR-025). File and
  function size live in `lint:size`.
- Files under 400 lines and functions under 75 (lines of code), split by sub-feature:
  `npm run lint:size` enforces it with a baseline that only shrinks; never add an entry (ADR-052).

## Coding conventions

- TypeScript `strict` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noPropertyAccessFromIndexSignature` (`process.env['CI']`), `noImplicitOverride`,
  `verbatimModuleSyntax` (`import type` for types) and `erasableSyntaxOnly` (no enums, namespaces or
  parameter properties: `as const` objects); no unreachable code or unused labels.
- No `any`, `as any`, `@ts-ignore` or non-null `!`; no `eslint-disable` in `src/` (budget 0).
  `undefined`, not `null`; `for…of`, not `.forEach()`; template literals. `camelCase`
  functions/variables, `PascalCase` types/classes, `SCREAMING_SNAKE_CASE` constants, `_prefix` for
  unused parameters. JSDoc on every exported function; at most 5 parameters (else an options
  object).
- Magic numbers go in the matching `src/constants/*.ts` (all in the initial bundle); a constant only
  lazy code uses goes in its lazy module (as `NAVIGATION` in `navigation/nav-updates.ts`).
- Non-ASCII characters in a CSS `content` string are escapes (`content: " \2713"`): the dev server's
  hot reload serves `text/css` without a charset, which turns a raw ✓ into `âœ“`.
- **External data is `unknown` until validated** with Valibot (`import * as v from 'valibot'`,
  ADR-039): always `v.safeParse(Schema, data)` with a fallback (result in `.output`), never
  `v.parse()`/`v.parser()` (`npm run lint:parse-safety`). Checks go in a pipe
  (`v.pipe(v.number(), v.safeInteger(), v.gtValue(0))`); defaults as `v.optional(v.string(), '')`;
  `v.looseObject`, `v.strictTuple`; types via `v.InferOutput<typeof Schema>`.
- **Rendering:** lit-html `html` templates, which insert values as text/attributes:
  every template reaches the page through `src/rendering/render.ts` (lint allows lit's `render()`
  nowhere else). `renderTemplate(template, element)` for an element the template owns: lit's diff,
  so a redraw (cart lines, route stops, a gallery, the map art viewer) updates it in place and the
  focused control, hover, scroll and painted canvases stay; `replaceContent(container, template)`
  only for content that is replaced rather than updated (a message, another state);
  `renderToElement(template)` for Leaflet icons and tooltips; code that builds its elements itself
  redraws them through `keepFocusThrough()` (the virtual list). All run through `keepingFocus()`
  (ADR-066): when a redraw removes or disables the focused control, the one that took its place
  gets the focus, so a view needs no focus code of its own; a control that is done is
  `aria-disabled`, not `disabled`. Never `innerHTML`/`outerHTML`/`insertAdjacentHTML` (ESLint blocks
  them) or `unsafeHTML`:
  shop, item, owner and player names are untrusted. Search highlighting: `highlightSegments()`
  (`search/text-match.ts`) and `<mark>`.
- **Trusted Types** (ADR-033): the CSP requires them. The `default` policy in `render.ts` only
  passes plain `div`/`span` markup for Leaflet's own `innerHTML`; never rely on it. A new script URL
  sink (`new Worker`, `serviceWorker.register`) gets a named policy that accepts only that URL,
  listed in the CSP's `trusted-types`.
- **Cascade layers** (ADR-033): `styles.css` declares
  `base, leaflet, layout, dialogs, components, mobile, overlays, states, test` and imports each
  `styles/*.css` file into one; a later layer wins whatever the specificity (`states` holds only
  states of the page every component's look gives way to). No `@layer` blocks or
  unlayered imports.
- **Leaflet is loaded on demand:** await `loadLeaflet()` (`src/map/leaflet.ts`) before creating a
  map; code that runs only while a map exists calls `leaflet()`; remove a map with `removeMap()`,
  not `map.remove()`. Types via `import type * as L from 'leaflet'`; never import `leaflet` at
  runtime elsewhere (it would land in the initial bundle). The app changes a map's view only
  through `moveAsApp()`/`setViewAsApp()` (`map/map-camera.ts`): any other move is the user's
  (`onUserMove()`, ADR-065), whatever the gesture. A map hidden in the page (the Route view left)
  neither moves nor requests tiles.
- Test-only behaviour belongs in test fixtures, not production code (ADR-003). Test hooks on
  `globalThis` are guarded by `import.meta.env.DEV || import.meta.env.MODE === 'e2e'`.

## Runtime constraints

- **Map server** (ADR-009, ADR-010): the page sends no referrer (the server answers 403 to a foreign
  `Referer`); tiles have no CORS headers: `<img>` only, no `fetch`/canvas; a missing tile is a 200
  with an empty body, removed on `error`. Request only what is visible: it is a community resource.
- **Workers Free plan** (every limit in ADR-054): 100k Worker requests a day (cache hits included)
  and 10 ms CPU per request for the whole account; Durable Objects 100k requests (WebSocket messages
  included); D1 5M rows read and 100k written a day; KV 1,000 writes. No Worker parses shop data. A
  change that adds requests, rows or writes says what it costs a day. Edge caching, logs and
  `compatibility_date`: ADR-040; what must not be cached answers `no-store` (streams, errors).
- **Worker code** uses `workers/shared` (ADR-055): `http.ts` (CORS, `json` and `error`, entity tags,
  `readBody(request, maxBytes)`: every POST reads its body with a cap) and `router.ts`. Worker
  source files stay under 300 lines (routes in `routes/`).
- **CSP** is a `<meta>` in `index.html`: when a host in `config.json` or a Worker URL changes,
  update `connect-src`/`img-src` (`src/csp.test.ts` checks them). No `https:` or `*` sources.
- **Service worker** (builds only, ADR-026): answers only the app shell, navigations and the shop
  data; list a new endpoint in `sw-routes.test.ts`. Nothing in the bundle may depend on the commit
  (its version is the content hash). A first shop data request gets the stored copy at once: code
  that must not act on old data (cart links) waits for `dataLoader.whenFresh()`.
- **Coordinates:** nether × 8 = overworld; normalise to overworld before any distance
  (`calculateRouteDistance`, ADR-008). Worlds: `'overworld' | 'the_nether' | 'the_end'`. The Dist
  column measures from `getDistanceOrigin()` (spawn, or "me" for Nearby, ADR-043), never 0, 0.
- **Shop data** refreshes every `dataRefreshMs` while visible (60 s, never overlapping, 30 s
  timeout; hidden: paused, or 5 min with alert notifications; architecture.md "Refresh"). It is
  processed in a worker (ADR-032) that reads no store: the pipeline takes `PipelineSettings`
  (`ValuationSettings` of `valuation/valuation-settings.ts` plus the mapping rules), built by the
  page (`getValuationSettings()`, `stores/valuation-settings.ts`) and by scripts
  (`loadPipelineSettings()`, `scripts/pipeline/`); anything new the pipeline needs goes in them,
  replaced, never mutated. Block conversions are passed explicitly (or `blockConversionsStore` in
  page views). The worker's own time limit is `SHOP_WORKER.PROCESS_TIMEOUT_MS`.
- **Admin shops** (owner `ADMIN_SHOP_OWNER`): `stock` is a placeholder for unlimited, so rank by
  `getRealStock()`, never `displayStock` (ADR-024). The shops Worker adds the mapper's and those
  trusted accounts reported from the game (ADR-048); tests use `tests/helpers/admin-shop-mocks.ts`.
- **Full chests** (ADR-038): trades of a shop whose sold items fill 54 slots carry `chestFull` and
  stay listed (struck through), but anything that counts prices (valuation, history, flips, alerts,
  Deals, Best per item) uses `isTradable()`, never `stock > 0` alone.
- **Identical trades** (ADR-045) are merged in the pipeline (`mergeIdenticalRecipes()`, highest
  stock, never the sum) only when the feed fully describes their items (`isFullyDescribed()`).
- **Hidden shops** (ADR-042) are a personal view: the search, alerts, flips, bulk plans and the
  cheaper cart leave them out through `isHiddenTrade()` / `whenHiddenShopsKnown()`
  (`app/hidden-shops-setup.ts`); they never reach the shop data worker, prices, the Deal % or a URL,
  and sync carries them only between the player's own devices.
- **Device sync** (ADR-045, `docs/sync-protocol.md`): protocol version 1 must keep working; tokens
  never go in URLs or telemetry. A synced store is a collection in `src/contracts/sync-values.ts`
  with an adapter in `sync/sync-stores.ts`; it reports every change, and writing it from sync never
  counts as the user's change. A change to a contract or to the route order
  (`routing/route-optimizer.ts`, `cart/cart-order.ts`, `cart/static-route.ts`, ADR-050) needs
  `npm run contracts:generate` and the same change in the mod:
  `.github/skills/contract-change/SKILL.md`.
- **Map art** (ADR-049, ADR-055, `docs/map-art.md`): only trusted accounts publish; a layout or
  removal made by hand is never undone by a mod's report. `contracts/map-colors.ts` (the game's
  `MapColor` palette) grows with a Minecraft version that adds map colours. A table or column the
  stored index lists needs its triggers. The mod reads `docs/map-art.md` and its example index: keep
  them in step.
- **Item textures** (ADR-057): the Collectables view reads each game texture out of Mojang's client
  jar with a `Range` request (a few hundred bytes, inflated in the browser), falls back to
  mcasset.cloud file by file when the jar's answer isn't a 206 (never read a whole jar). Every item
  is drawn as the plain game draws it: no resource pack. The repository holds no texture. A new Minecraft version regenerates the index
  (`scripts/generate-item-textures.ts`); its hosts must stay in `connect-src` (`csp.test.ts`), and
  tests reach none of them (`tests/helpers/item-texture-mocks.ts`, blocked by the default mocks).
- **Bundle budget** (ADR-021): initial JS ~40.4 kB brotli; `size-limit` fails CI above 40.6 kB (it
  varies ~50 bytes per build), 2.9 kB for `sw.js` (~2.8 kB; its precache list names every chunk), and a named budget ~5 % over every
  lazy chunk or worker over ~2 kB (a `path` glob with the 8-character hash matching one file). A new
  chunk over ~2 kB gets an entry; raise a budget only in the change that grows it, saying why. Code
  only lazy code needs goes in its own module, never behind a barrel the initial code imports;
  lazy-only icons go in `rendering/icons-extra.ts`; reach maps and navigation through
  `app.shopMapDialog`/`app.navigation` (`app/maps-lazy.ts`); keep valuation maths out of the page
  (the Deal % comes from the shop data worker). Prefer small in-house code over new runtime
  dependencies.
- Thresholds live in `src/constants/thresholds.ts`, in their lazy module, or in `src/contracts/`
  when shared: `ARRIVAL_DISTANCE`/`ARRIVAL_DWELL_MS` (`contracts/route.ts`: a stop is reached after
  5 s within 4 blocks, in its world, the same in the game mod).

## Testing

| Code under test | Test | Location |
|-----------------|------|----------|
| Pure function | Vitest unit test | `src/**/x.test.ts` next to `x.ts` (also `tools/`, `scripts/`) |
| Broad input domains | fast-check property test | `src/library.property.test.ts` |
| Worker | Vitest with stubbed `fetch`; D1 via `tests/helpers/d1-stub.ts` (node:sqlite); Durable Objects via `tests/helpers/sync-worker-stub.ts` | `workers/*/index.test.ts` |
| Contract artifacts and route vectors | Vitest (regenerated in memory) | `scripts/contracts/*.test.ts` |
| User-visible behaviour | Gherkin scenario + steps | `features/*.feature`, `features/steps/` |
| Layout/CSS invariants, perf, request budgets | Playwright spec | `tests/*.spec.ts` |
| Service worker | Playwright spec on a preview build | `tests/pwa.spec.ts` (`npm run test:e2e:pwa`) |

- Unit tests run in Node without a DOM. Vitest has two projects (ADR-053): `pure` (src, tools; no
  isolation) and `isolated` (workers, scripts, and tests that mock modules or stub globals; found
  automatically). A test that changes module state must reset it.
- Coverage is by convention (`scripts/test-convention.ts`, ADR-053): browser-tested modules are
  named `-view/-viewer/-dialog(s)/-page/-panel/-setup/-lazy/-loader/.worker.ts` or sit in
  `src/app|rendering|navigation|quick-search`; everything else is measured (global 88/83/87/89, 95 %
  lines for routing, contracts and the pure cart and sync files). Every non-UI module in src and
  workers needs a sibling `*.test.ts` (`npm run lint:tests`), unless it holds only types and literal
  constants.
- Specs import `test` from `tests/helpers/global-setup.ts`, step files `Given/When/Then` from
  `features/steps/fixtures.ts`: both disable animations and mock the optional Workers. Never hit
  real endpoints: mock with `page.route` and the patterns in `tests/helpers/endpoints.ts`. The
  fixtures and helpers (app, config, players, tiles, the `syncServer` with its scripted game mod,
  map art, touch, outages, the clock) are in `.github/skills/scenario-writing/SKILL.md`.
- Never sleep (`waitForTimeout` is a lint error): wait for conditions (`expect(...).toBeVisible()`,
  `expect.poll`), also for what loads on demand. Timers run on `page.clock` ("N seconds pass"); what
  changes in an animation frame settles a frame late: poll layout.
- `@wip` scenarios describe behaviour not built yet, each with a comment why; bddgen leaves them out
  like `@skip`.
- A scenario says only what its steps check (`npm run lint:scenarios`): a step uses every value its
  sentence gives (the numbers, names and coordinates; never a `_`-prefixed parameter, a fixed shop
  behind "a shop at (x, z)" or a placeholder name swapped for whatever row comes first), a `Then`
  asserts the value it names (not only that something is visible), and a `Given` that describes the
  fixture checks it. Fixtures are chosen so the scenario fails without the behaviour (two orders
  that differ, an excluded offer that would otherwise win). A scenario rewritten with a feature
  keeps its coverage: an unused step (`lint:scenarios:unused`) is what a deleted one left behind,
  and the comments, feature intro and ADR change with it.
- Escape closes a modal or a menu, never a view (ADR-058): scenarios of a view press Escape only
  to check it stays.
- Mutation testing (Stryker) runs weekly (full) and, incrementally, on PRs touching pure modules
  (`stryker.config.mjs`; a new pure module that deserves it goes in its `mutate` list and the
  workflow's `paths`, ADR-056).

## Debugging

```js
localStorage.debug = 'app:*';            // all: app:navigation, app:playerpoll, app:map, app:tiles, app:interpolation
localStorage.debug = 'app:*,-app:tiles'; // all but tiles
delete localStorage.debug;
```

Reload after changing it; enable the "Verbose" console level. Every build exposes `__cartStore`,
`__favoritesStore`, `__leafletMap` and `__navMap` on `globalThis`; the dev server and `--mode e2e`
builds also `refreshShopData()`, `__showToast`, `__currentPlayerPosition`, `__reportedPositions` and
the nav map state (`src/test-globals.d.ts`).

## Git

- Branches: `main` (production), `develop`, `feature/*`, `fix/*`, `chore/*`. CI uploads the tested
  `dist/`, and `deploy.yml` publishes that artifact to Pages without rebuilding.
  `deploy-workers.yml` deploys changed Workers (skipped without the Cloudflare secrets, see README).
  CodeQL and dependency review run on pull requests.
- CI (ADR-056): the E2E shards and PWA tests run in Playwright's Docker image
  (`mcr.microsoft.com/playwright:v<version>-noble`, as user 1001): no browser or apt install.
  Its tag must equal the installed `@playwright/test`; Dependabot cannot move it, so a Playwright
  update (its own Dependabot group) fails `lint:lockfile` with the tag to set in `ci.yml`.
  Mutation testing is incremental: the weekly run is full (`--force`) and caches Stryker's
  `reports/stryker-incremental.json`; a PR only tests mutants in changed code or covered by
  changed tests. `mod-contract.yml` copies the contract to the game mod on `main` and opens or
  updates one PR there (branch `contract/sync`; secret `MOD_REPO_TOKEN`, see README).
- Conventional commits, enforced by commitlint. Types: `feat`, `fix`, `perf`, `refactor`, `test`,
  `docs`, `chore`, `ci`, `style`, `revert` (no `build`). Header up to 100 characters, body lines
  under 100; explain why, not what.
- Worktrees share one stash: use WIP commits on your branch, not `git stash`.

## Documentation

- `docs/architecture.md` (how the parts work together, lazy chunks, persistence), `docs/glossary.md`
  (domain terms), the game mod's contract (`docs/sync-protocol.md`, `docs/shop-deals.md`,
  `docs/map-art.md`, generated `docs/contracts/`).
- Skills (`.github/skills/`): `new-feature`, `contract-change`, `dialog-design`, `scenario-writing`.
- `docs/adr/`: decisions (all listed in README). Read the relevant ADR before changing an
  established pattern, and add one (next free number) for a new one:
  - Data and prices: 001 price aggregation, 018 deviation model, 019 exchange rates, 024 admin
    shops, 029 price history, 030/035 watchlist alerts, 032 shop data worker, 034 new trades, 037
    price graph, 038 full chests, 044 flip alert, 045 identical trades, 046 shop deals for the mod,
    047 trade chains, 048 reported shops, 049 map art (§14 Similar order, §15 groups by hand, §17 near copies stacked), 059
    bargains and the Opportunities dialog
  - Search and UI: 007 virtual scrolling, 023 lenses and scopes, 031 share links, 036 dialog shell,
    041 bulk planner and cheaper cart, 042 exclusions and hidden shops, 043 Nearby and the results
    map, 057 the Collectables view and item textures read from the game's jar, 058 views over one search,
    060 sticky bars (measured heights, background layer, the content's scroll clearance),
    062 touch floors sized by the pointer, 064 a gallery draws again in place,
    066 UI state through redraws (focus kept by every redraw)
  - Maps and navigation: 004 route optimisation, 008 nether coordinates, 009/010 map server tiles
    and requests, 011 player interpolation, 027 player stream, 050 route modes (shared with the mod),
    061 the Map view's map changed in place (layers, refreshes) and fitted only for other shops,
    065 who moves the navigation map (app or user) and when it draws
  - Platform: 002 BDD tests, 003 animations off in tests, 005 stores, 006 zod (superseded by 039
    Valibot), 021 lean dependencies and lazy chunks, 022 agent feedback loop, 025 tiered tooling,
    026 PWA, 028 real-user monitoring, 033 cascade layers and Trusted Types, 040 Workers edge
    caching and logs, 045 device sync, 051 contracts as code, 052 ratchets, 053 test speed and
    coverage convention, 054 usage monitoring, 055 shared Worker HTTP and the map art index,
    056 faster CI (E2E container, incremental mutation testing) and the contract PR to the mod,
    063 modals that are history entries and the focus given back,
    067 state kept for what it is about (keyed by its owner) and loads that recover (fail, retry),
    068 the device list pushed to the account's devices (`devices`) and pairing codes that end,
    071 scenarios that check what they say (honest steps, Definition of done tags, no unused steps)
