# ADR-021: Lean Runtime Dependencies

## Status
**Implemented** - 2026-11

## Context

The site is used on phones in-game (alt-tabbed) as well as on desktops. In
November 2026 the initial JavaScript was 132 kB gzip, of which only 42 kB was
the app itself:

| Dependency | gzip | Used for |
|------------|------|----------|
| leaflet | 43 kB | Maps, only once a map dialog opens |
| zod | 26 kB | Validating a handful of schemas |
| virtual-scroller | 18 kB | Windowing equal-height rows |
| debug + ms | 2.5 kB | Namespaced console logging |

Main-thread work also mattered: valuating 6.7k trades took ~0.8 s per load and
per 60 s refresh, and every refresh downloaded and re-processed the full
payload even when nothing had changed.

## Decision

Keep the initial bundle small and load heavy features on demand.

1. **Leaflet on demand.** `src/map/leaflet.ts`: `loadLeaflet()` is awaited
   before a map is created, `leaflet()` is used while a map exists, and
   `prefetchLeaflet()` loads it when the browser is idle after the first data
   load. Only type imports of `leaflet` are allowed elsewhere. Leaflet's CSS
   is bundled through `styles.css` (no CDN request, no CSP exception, no
   version drift).
2. **zod/mini** instead of classic zod (ADR-006); replaced by **Valibot** in
   2026-12, which saved another 5.2 kB brotli (ADR-039).
3. **In-house virtual list** for equal-height rows (ADR-007).
4. **In-house logger** in `src/debug.ts`, same `localStorage.debug` patterns as
   the `debug` package.
5. **lit-html** for templates: escaping by default for untrusted shop data at
   ~3.5 kB gzip, without adopting a framework.
6. **Cached statistics:** `countIndependentShops` and `median` are cached per
   price array (keyed on length; arrays only grow), cutting valuation from
   ~0.8 s to ~0.1 s.
7. **Conditional refresh:** the shops Worker forwards `ETag`/`Last-Modified`
   with `Cache-Control: public, max-age=0, s-maxage=…` (browsers revalidate,
   the edge keeps it up to 15 s, ADR-040); the app refreshes with
   `fetch(url, { cache: 'no-cache' })` and skips processing when the body is
   unchanged.
8. **Exchange rates dialog on demand** (added 2026-11-28, when the initial
   bundle hit the 56 kB brotli limit). The Exchange rates and Flips dialogs
   (`dialogs/rates-flips-dialogs.ts` with `rates-panel.ts`, `flips-panel.ts` and
   `valuation/rate-presentation.ts`) and `valuation/flips.ts` are only needed
   once the dialog opens, so they are a separate chunk
   (`exchange-rates-dialog`, ~4.5 kB gzip). `createExchangeRates()`
   (`app/exchange-rates.ts`) imports it once; the dialog opens when it has
   loaded. It is prefetched right after the first data load, so in practice
   the dialog opens without a wait. Like Leaflet, other modules may only
   type-import these modules. (Amended 2026-12: Rates and Flips, first two
   tabs of one dialog, are two dialogs with their own header buttons; they
   still share this chunk, opened with `app.exchangeRates.open('rates')` or
   `open('flips')`.)
9. **Biome item rules on demand** (added 2026-11-28, ADR-023). The item
   lists of the 29 biomes (`search/biome-rules.ts`, ~1.6 kB gzip) load via
   `loadBiomeRules()` when the browser is idle after the first data load, or
   earlier when a field menu opens or the URL has a biome; the quick search
   then searches again. The catalogue of names stays in the initial bundle.
10. **Every feature the first render does not need is a lazy chunk** (added
    2026-12, during the overhaul). The pattern: wrap the `import()` in
    `loadOnce()` (`app/load-once.ts`: one shared load, retried after a
    failure), keep only a small entry (and type imports) in the initial
    bundle, and prefetch after the first data load what is likely needed.
    A lazy entry may re-export several functions so that they share one
    chunk (`app/share-lazy.ts`); that is the only allowed re-export layer.
    A module that two lazy chunks import becomes a chunk of its own, and
    the first such chunk adds Vite's preload map (~0.15 kB brotli) to the
    initial bundle: put what two chunks share, such as a few constants, in
    `src/constants/` instead (`PRICE_TRENDS`, shared by the chart and the
    row trend arrows).
    The chunks of a build:

    | Chunk | Contents | Loaded |
    |-------|----------|--------|
    | `leaflet-src` | Leaflet | Idle after the first load, or when a map opens |
    | `maps-lazy` | Shop map dialog and live navigation (item 11) | Prefetched after the first load; a map, navigation or the Route tab |
    | `cart-route` | The cart's route and the route optimiser (item 13) | With `maps-lazy` or `route-copy` |
    | `biome-rules` | Biome item rules (item 9) | Idle, a field menu, or a biome in the URL |
    | `autocomplete` | The search fields' menus: view, keys, picks, backdrop (item 14) | As the search fields are set up |
    | `exchange-rates-dialog` | Rates and flips (item 8) | Prefetched after the first load |
    | `valuation-model` | Currency graph and `restoreValuation()` (item 11) | With the exchange rates dialog or `shop-pipeline` |
    | `trade-details` | Trade details dialog | Prefetched after the first load |
    | `favorites-dialog` | Watchlist dialog and alert controls | Prefetched after the first load |
    | `trade-context-menu-view` | Row context menu | Prefetched after the first load |
    | `toast-view` | Toast rendering (`showToast()` is the entry) | First toast |
    | `virtual-list-focus` | Grid roving tab stop and Home/End/Page keys (ADR-007) | First focus inside the results |
    | `player-feed` | Shared player stream/poller (ADR-027) | With a map |
    | `share-lazy` | Cart link codec, resolver, import dialog, Share (ADR-031) | First share, or a cart link in the address |
    | `price-history-view` | Price history chart (ADR-029) | With the trade details, when `historyUrl` is set |
    | `history-lazy` | Fetches the row trend arrows (ADR-029) and the new trades (ADR-034) | After the first load, when `historyUrl` is set |
    | `alert-notifier` | Price alert matching and delivery (ADR-030) | Once an item has alerts on |
    | `register` | Service worker registration (ADR-026) | After the first load, production builds |
    | `session`, `rum`, `web-vitals` | Telemetry (ADR-028) | After the first load with `telemetryUrl`; `rum` and `web-vitals` only for sampled or failing views |
    | `shop-data.worker` | Shop data pipeline in a worker (ADR-032) | Started with the data loader |
    | `shop-pipeline` | The same pipeline on the main thread | Only when the worker fails |
    | `refresh-loader` | Shop data refreshes after the initial load (item 15) | Alongside the initial load |
    | `visibility-poller` | Polling that pauses while the page is hidden, shared | With `refresh-loader`, the history or a map |
    | `valibot` | Valibot, for every lazy chunk that validates (ADR-039, item 15) | With the first of those chunks |
11. **Maps and the currency graph on demand** (added 2026-12-06, when the
    initial chunk was 58.96 kB brotli against the 59 kB limit). Only Leaflet
    was lazy: the code of the shop map dialog (`src/map/`) and of live
    navigation (`src/navigation/`, the player position service) was ~38 kB
    minified of the initial chunk. Both are now one `maps-lazy` chunk
    (`app/maps-lazy.ts`, a re-exporting lazy entry like `share-lazy`): they share
    their tiles, player markers and player positions, so two chunks would
    add a third shared one. `createShopMap()` and `createNavigation()` keep
    a small entry in the initial bundle; `loadOnceKeeping()`
    (`app/load-once.ts`) hands out the loaded handlers synchronously, so
    once the chunk is in (it is prefetched after the first load) a map
    opens and the Route tab renders as before. Calls that only happen while
    navigating go straight to the loaded handlers. The page also rebuilt
    the currency graph (`restoreValuation()`) on every data load although
    only the exchange rates dialog uses it: the data loader now keeps the
    worker's price tables and the dialog restores the valuation when it
    opens, so `valuation/currency-graph.ts`, `statistics.ts` and
    `valuation-model.ts` left the initial chunk too (`item-identity.ts`
    stays: library, lenses and search use it to render). The initial chunk
    went to 45.8 kB brotli (53.0 kB gzip); together with Valibot (item 2) it
    is 40.8 kB brotli (47.1 kB gzip).
12. **Search menus and pills on demand** (added 2026-12-06, when eight
    feature branches merged at once took the initial chunk to 44.98 kB
    brotli). What only an open menu or an active scope shows left the
    initial chunk: the field menus' rows (`field-menu.ts`, the price change
    submenu) behind `quick-search/lazy-field-menu.ts`, which shows
    "Loading…" until they arrive (42.80 kB with the next item); the pill row
    (`scope-pills.ts`, drawn once a scope narrows the results, also from
    the URL; the submenu IDs moved to `submenu-ids.ts`); the list renderer
    (`menu-list.ts`, 42.19 kB); the bulk planner's wiring
    (`app/bulk-trade-dialog.ts`, then named `bulk-buy-dialog.ts`) with one shared `toastLoadFailure()`
    (42.06 kB); and the route timeline, which only navigation draws, into
    `maps-lazy` (41.6 kB brotli, 48 kB gzip). The menus, the list renderer
    and the pills start loading as the search fields are set up, beside the
    first data load, so they are in before the first menu opens; the rest
    loads with the dialog that uses it. Until the list renderer is in, a
    list stays closed (the keys act as for a closed list) and opens when it
    arrives; a failed load of the menus or the pills is told in a toast and
    tried again at the next use (41.76 kB brotli).
13. **Lazy-only code out of initial modules** (added 2026-12-07, when the
    initial chunk was 41.93 of 42 kB brotli). A module lands whole in the
    chunk of its static importers, whatever exports they use, so code that
    only lazy chunks call still rode along: the cart barrel
    (`cart/index.ts`) re-exported `cart-route.ts`, which pulled in the route
    optimiser (41.71 kB); the Dist column and the Nearby filter took
    `calculateRouteDistance()` from `route-optimizer.ts` and the cart dialog
    its shopping list from `navigation-helpers.ts`, so the 2-opt optimiser
    and the nav map helpers came too; they are now
    `routing/route-distance.ts` and `cart/shopping-list.ts`, and the route
    and the optimiser are a `cart-route` chunk shared by `maps-lazy` and
    `route-copy` (40.86 kB). Constants only one lazy module reads moved
    into it (`NAVIGATION`, `ZOOM_HEIGHT`, `DEVIATION`, `RECENT_SEARCHES`,
    `TOAST`, `PWA_UPDATE_CHECK_MS`; 40.74 kB), and the shop data and player
    schemas left `types.ts` (`data-loader/shop-data-schema.ts`,
    `map/player-schema.ts`; 40.62 kB brotli, 46.6 kB gzip). Nothing the
    first render uses waits for a chunk it did not wait for before.
14. **Search menus on demand, and a budget per chunk** (added 2026-12-13,
    when the initial chunk was 41.99 of 42.5 kB brotli, up from 40.83 kB on
    Dec 6). A source map diff of the two builds showed no single culprit:
    Valibot grew 2.4 kB minified (it is one module, so the initial chunk
    holds every Valibot function any lazy chunk uses: sync, map art,
    history), Vite's preload map 1.7 kB (one entry per lazy chunk), and
    small setup modules of new features (sync, Nearby, recent searches,
    named items, enchantment search) the rest. The largest piece the first
    render does not use was the search fields' menus: `autocomplete.ts` with
    its view, keys, picks and backdrop, ~9 kB minified. They are now the
    `autocomplete` chunk, reached through `app/search-menu-lazy.ts` and
    loaded as the fields are set up (beside the first data load, like item
    12). Until it is in, `quick-search/lazy-autocomplete.ts` keeps the keys
    of a closed menu (Alt+↓ and a fresh Backspace that removes a pill
    included) and replays the latest opening (a click, typing, Alt+↓, a
    pill) once it arrives if the field still has the focus; a failed load
    the user waits for is told in a toast. The initial chunk went to 39.79
    kB brotli (133.5 kB minified). Later the same day, after more streams
    merged, it was 40.35 kB: splitting the quick search and the renderer
    into smaller modules cost ~300 B (property names the minifier cannot
    shorten across modules). Code only lazy chunks call left the initial
    modules: the Buying menu's shop suggestions (`search/shop-suggestions.ts`,
    which `quick-search/shop-menu.ts` now computes from the trades itself),
    the map's shop summaries (`search/shop-summary.ts`, reached through
    `app/maps-lazy.ts`), the valuation input of a trade
    (`valuation/trade-input.ts`, only the shop data pipeline) and the field
    menus' per-side scope helpers (`search/scope-sides.ts`): 39.77 kB. A
    module that two lazy chunks share becomes a chunk of its own and adds a
    preload entry, so each of these has one lazy importer
    (`getScopeBiome()`, which the pills use too, stayed in `scope.ts`).
15. **Valibot and the refreshes out of the initial chunk** (added
    2026-12-15, at 39.68 of 40.2 kB brotli). Valibot is one module, so the
    initial chunk held every Valibot function any lazy chunk used: 11.1 kB
    minified. The first render's inputs (config, settings files, saved
    cart, watchlist and route progress) are now checked with small guards
    (`src/guards.ts`, ADR-039's amendment) and Valibot is a `valibot` chunk
    of the lazy chunks (named in `vite.config.ts`): 37.82 kB. The shop data
    refreshes (the poller, the refresh download, applying new data and
    marking new trades) only start after the first render: they are the
    `refresh-loader` chunk, requested at the start of the initial load and
    started when it has rendered; `refreshShopData()` waits for it, and a
    failed load counts as a failed refresh (what waits for current data
    goes on) and is tried again at the next refresh or when the browser is
    back online; the first load that succeeds starts the refreshes from the
    initial load (`data-loader/load-and-start.ts`, `tests/refresh-loading.spec.ts`).
    The initial load keeps `fetchInitialShopData()`
    (`shop-fetch.ts`); the refresh download moved to `refresh-fetch.ts`
    and the validator to `data-source.ts`. The initial chunk went to 37.2
    kB brotli (119.8 kB minified).

`size-limit` (package.json) enforces the budget in CI: 42 kB brotli for the
initial chunk (lowered from 59 kB in 2026-12 when Valibot replaced zod/mini
and the maps and the currency graph moved out, items 2 and 11: the measured
size plus ~1 kB; it had been raised from 58 kB earlier that month
for the flat line icons and the row cart badge), 3 kB for the service worker.
It was raised to 42.5 kB in 2026-12 for the map art icon on the rows (the
chunk was 42.0 kB): the initial chunk names the lazy chunks by their content
hashes, so its size varies by ~50 bytes between builds, and a budget with no
room fails CI on that noise alone. After item 14 it is 40.2 kB (the measured
size plus 0.5 kB), the service worker's 2.7 kB, and every lazy chunk or
worker over ~2 kB brotli has a named budget ~5 % above its size, so lazy
growth shows too. Each `path` is a glob with the 8-character hash
(`dist/assets/maps-lazy-????????.js`) that matches exactly one file: a
renamed or split chunk fails the check until its entry is updated. A new
chunk over ~2 kB gets an entry; a budget is raised in the change that
grows the chunk, with the reason in the commit. After item 15 the initial
chunk's budget is 37.7 kB (the measured 37.2–37.3 kB plus ~0.4 kB) and
the shared `valibot` chunk has one of 2.5 kB. The view tabs (ADR-058) raised
it to 38.7 kB (37.34 → 38.27 kB, ~3.3 kB minified): the address can name a
view at load and the tabs, their keys and the Trades count work before any
lazy code, while the galleries' filter (`views/gallery-filter.ts`) and the
Map view's wiring (`app/map-view-setup.ts`) stay lazy. Typing without lag
raised it to 39.1 kB (38.27 → 38.8 kB): the search keeps its matches for
the menus' counts, the tab counts wait for idle time and the rows keep
their measured height, all on the path of the first render. A row opening
the Map view on its shop raised it to 39.3 kB (38.8 → 39.03 kB): the views'
history entries remember the view before and the row's shop (read back with
a small check, not a schema, so the validation library stays lazy), and the
Map view's ✕ and Escape go back to it. The Route view (live navigation in
a tab while navigating) raised it to 39.5 kB (39.03 → 39.23 kB): a view
can now be turned off again and an address naming it then shows the
trades, and Escape leaving a view moved into the views. The service
worker's budget went from 2.7 to 2.8 kB at the same time: it lists every
chunk by its content-hashed name, which compresses poorly, so it drifts by
some 30 bytes between builds (2.68 → 2.71 kB with no change of its own).

What keeps code out of the initial chunk, as rules (AGENTS.md keeps them
short): a module lands whole in the chunk of its static importers, so code
only lazy code needs goes in its own module (as `routing/route-distance.ts`
beside the route optimiser) and is never reached through a barrel
(`index.ts`) the initial code imports. Line icons used only by lazy code
(watchlist, row menu) go in `rendering/icons-extra.ts`, not `icons.ts`, so
their path data stays out of the initial chunk. The shop map and live
navigation are reached through `app.shopMapDialog` and `app.navigation`,
never by importing `map/` or `navigation/` handlers statically; pure helpers
are fine (`map/worlds.ts` from anywhere, `map/map-math.ts` only from code
that loads with a map). The Deal % is calculated in the shop data worker and
the page only looks it up (`search/deviation.ts`), so valuation maths stays
out of the page: the exchange rates dialog restores the valuation from the
price tables (`restoreValuation()`) only when it opens.

## Consequences

- Initial JS: 132 kB → 57 kB gzip (lit-html included); 62 kB gzip (53 kB
  brotli) after the exchange rates dialog moved out, with more features. At
  the end of the overhaul (December 2026) it is 67 kB gzip (57.3 kB brotli)
  with the PWA, share links, price history, alerts, the player stream and
  telemetry, whose code is almost all in the chunks above. Moving the
  dashboard out (ADR-034) took it to 65 kB gzip (56.0 kB brotli). With the
  price change filter and the new trades the initial chunk grew to 66.6 kB
  gzip (57.06 kB brotli); removing the dashboard's wiring and the snapshot
  schemas (ADR-034) brought it to 66.25 kB gzip (56.8 kB brotli). After
  more features it reached 68.9 kB gzip (58.96 kB brotli); moving the maps
  and the currency graph out (item 11) took it to 53.0 kB gzip (45.8 kB
  brotli), and with Valibot (item 2) to 47.1 kB gzip (40.8 kB brotli).
  Eight features merged together (copy route, help, enchantment search,
  recent searches, exclusions and hidden shops, Nearby and the results
  map, the bulk planner and cheaper cart) took it to 44.98 kB brotli; item
  12 brought it back to 41.6 kB brotli (48 kB gzip). More features took it
  to 41.93 kB brotli; item 13 brought it to 40.62 kB brotli (46.6 kB gzip).
  More features took it to 41.99 kB brotli; item 14 brought it to 39.79 kB,
  and after more merges (40.35 kB) to 39.77 kB. More features took it to
  39.68 kB; item 15 brought it to 37.2 kB brotli (119.8 kB minified).
- A new runtime dependency needs a size check (`npm run build` prints gzip
  sizes) and should be loaded on demand if it is not needed for the first
  render.
- Code that touches Leaflet must respect the load order; tests poll for the
  map (`__leafletMap`/`__navMap`) instead of assuming it exists right after a
  dialog opens.
