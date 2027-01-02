# Architecture

Static single-page app (Vite, vanilla TypeScript, lit-html templates, Leaflet
maps), installable as a PWA. See [AGENTS.md](../AGENTS.md) for the folder
layout and conventions; this document explains how the parts work together.

## Runtime overview

```
GitHub Pages (static: index.html, JS, CSS, sw.js, public/*.json, icons, manifest)
        │
Browser ├── shop data ─► pvc-shops Worker ──► map server /shops/data.json + mapper admin shops + reported shops (60 s refresh while visible, ETag/304)
        ├── players ───► pvc-players Worker ► map server /maps/tiles/players.json (SSE /stream while a map or Nearby from me is open, polling fallback)
        ├── history ───► pvc-history Worker ► D1 (written hourly by GitHub Actions) (trade details, row trend arrows, new trades; optional)
        ├── sync ──────► pvc-sync Worker ───► a Durable Object per account (WebSocket while sync is on; the game mod connects too; optional)
        ├── reports ───► pvc-telemetry Worker ► Workers Analytics Engine            (one beacon per sampled view, optional)
        └── tiles ─────► map server /maps/tiles/minecraft_{world}/{zoom}/{x}_{z}.png (<img>, no referrer)
```

The map server sends no CORS headers, so JSON goes through the Workers
(`workers/`). Tiles are plain images and need no Worker. On `localhost` the
app reads `public/data.json` (`npm run fetch-data`) instead of the shops
Worker. All Workers share the account's Free plan budget (100k requests a
day, 10 ms CPU per request), so none of them parses the shop data. The shops,
players (JSON list) and history Workers are cached at Cloudflare's edge
(Workers Caching, per `s-maxage`/`max-age`), so repeat requests cost no CPU or
upstream request, though they still count as requests. Every Worker sends a
sample of its invocations to Workers Logs (ADR-040). They share their HTTP
plumbing (`workers/shared/http.ts`: CORS, JSON errors, entity tags, capped
body reads) and a method and path route table (`workers/shared/router.ts`,
ADR-055). Usage: a daily GitHub Action reads the GraphQL Analytics API
(`scripts/usage-report/`) and raises an issue near a Free plan limit
(ADR-054).

## Composition

`main.ts` is the composition root. On `DOMContentLoaded` it creates the
handlers in order (data loader, quick search, search, watchlist,
shop map, renderer, cart, navigation) and calls the `src/app/*` setup
functions that wire the DOM. Handlers share one `App` object
(`app/app.ts`) whose getters return the handlers; a handler only uses another
one lazily, inside a callback, since it may be created later.

Before anything else, `setupTelemetry()` installs the error buffer,
`setupShare()` takes a cart link out of the address (below) and `setupSync()`
takes a pairing link out of it (Device sync).

**Rendering and the focus: one design** (ADR-066 §7, with ADR-063 and ADR-064).
Every template goes into the page through `rendering/render.ts`:
`renderTemplate()` (lit's diffing `render()`, which lint allows nowhere else)
for content updated in place (cart and route lists, galleries, the map art
viewer, the Opportunities cards: elements, focus, hover, scroll and painted
canvases stay), `replaceContent()` for content replaced by another state.
Both run the redraw through `keepingFocus()` (`rendering/focus-keeper.ts`,
loaded by the first redraw), as does code that builds its elements itself
(`keepFocusThrough()`: the virtual list's new rows): when a redraw removed or
disabled the focused control and nothing else took the focus, the control at
the same place in the new content takes it (the next line's ✕ after a
removal, the line above after removing the last), with the scrolled parts on
the way there scrolled back; with nothing left to focus in or around it (a
dialog's footer whose buttons all wait for a request), the element its dialog
opened with, never the page's body. So no view or dialog has focus code of its own
for a redraw; a button that is done (a card's "✓ In cart",
`rendering/cart-add-button.ts`) is `aria-disabled`, not `disabled`, so it
keeps the focus. When something closes (a dialog, the row menu, the Layers
panel, the arrange bar, Back to a view) the focus is given back through
`giveFocusBack()` (`rendering/focus-back.ts`, no ring); a modal that gives way
to another (`giveWay()`, the cart under a stop's map) gets it back on the
control that had it when `openDialog()` opens it again; a dialog shown in the
page (`showInPage()`: the Map and Route views) leaves it where it was.

## Startup and data flow

1. **Share fragment.** `setupShare()` reads `#cart=…` and removes it with
   `history.replaceState` before the URL sync starts, so no history entry
   keeps it. The lazy `share-lazy` chunk starts loading at once; the import
   dialog waits for `dataLoader.whenFresh()` (ADR-031): after a stored copy,
   until the refresh that follows has settled.
2. **Files.** The data loader loads `config.json`, `core_currencies.json`,
   `block_conversions.json` and `trade_conversions.json` alongside the shop
   data (`dataUrl`, which waits only for the config). Every file is validated
   with Valibot `safeParse` (ADR-039). The shop data request uses the default cache
   mode, so the service worker answers with its stored copy at once; a copy
   that fails to process is requested again with `no-cache` (network first),
   and so is Retry after a load error (`fetchInitialShopData()`,
   `data-loader/shop-fetch.ts`).
3. **Worker pipeline** (ADR-032). The response body goes to a module worker
   (`data-loader/shop-data.worker.ts`, started when the loader is created).
   `shop-pipeline.ts` parses and validates the payload, merges the trades a
   shop lists more than once into one (`mergeIdenticalRecipes()`,
   `identical-trades.ts`, ADR-045: highest stock, only items the feed fully
   describes), turns each recipe into
   a `Trade` (`processTrade()`, `library.ts`), marks the trades of a shop
   whose chest is full (`isChestFull()`, `chest-space.ts`, ADR-038), computes its key
   (`getTradeKey()`), builds the valuation and every trade's deviation. The
   settings the pipeline needs (config, core blocks, block conversions,
   mapping rules) are sent once, and again only when one of them is replaced
   (`PipelineSettings`, `isSameSettings()`); the worker keeps them, and the
   pipeline reads no store: the valuation takes `ValuationSettings`
   (`valuation/valuation-settings.ts`), which the page builds from its stores
   (`getValuationSettings()`, `stores/valuation-settings.ts`). Trades come
   back in messages of 1,000, each posted as it is made, then the price tables. Without a working worker
   (no `Worker`, blocked script, or no answer within
   `SHOP_WORKER.PROCESS_TIMEOUT_MS`, 15 s: the worker's own limit, apart from
   the refresh's abort signal) the same
   pipeline runs on the main thread from the lazy `shop-pipeline` chunk.
4. **Valuation** (`src/valuation/`, ADR-019, ADR-069), computed in the worker from
   the tradable trades (in stock, chest not full: `isTradable()`; the same
   rule holds for the flips, alerts and price history) and the 30-day smoothed
   prices fetched in parallel from `GET /market-prices` (`market-prices-fetch.ts`);
   each pair's market price is the stock-weighted `reasonablePrice()` blended
   with the 30-day EMA (`valuation/market-price.ts`, ADR-069):
   the tradable trades (in stock, chest not full: `isTradable()`; the same
   rule holds for the flips, alerts and price history):
   - trades are converted to **base units** (a block that crafts back into
     its base counts as that base, 1 Diamond block = 9 Diamond);
   - `calculatePairPrices()` collects per-unit prices per (item, currency);
   - `buildCurrencyGraph()` derives Buy/Sell exchange rates between
     currencies from direct markets, or composed through other currencies
     (Sell never above Buy);
   - `calculateItemValues()` derives emerald values anchored to those rates;
   - `buildMarketReferences()` (`valuation/price-graph.ts`, ADR-037) fits the
     price graph over all markets and gives each a reference price;
     `buildYardsticks()` (`valuation/yardstick.ts`) picks each good's cheapest
     market in a currency with a tight exchange rate.
   `createDeviationCalculator()` (`search/deviation-calculator.ts`) then
   judges every trade, also in the worker: against its market's reference,
   or against the item's yardstick when another currency is at least ×1.5
   cheaper in cash (ADR-037). Thin markets give an estimate, shown as "≈"
   and never counted as a deal; offers that fit no market (two-item costs)
   are estimated in emerald values (ADR-019). Trust requires enough
   **independent shops** (clustered by distance and owner).
   On the page, `createDeviationLookup()` (`search/deviation.ts`) only looks
   up the worker's deviations, and the data loader keeps the posted price
   tables; the exchange rates dialog and the bulk planner (lazy chunks)
   rebuild the currency graph from them with `restoreValuation()`
   (`valuation/valuation-model.ts`, once per data load:
   `app/restored-valuation.ts`) when they open. So the price graph, the
   calculator and the currency graph never load in the initial bundle. The
   exchange rates dialog is itself a calculator: `calculateEquivalents()`
   (`valuation/rate-calculator.ts`) turns an amount of one currency into
   every other, on the Buying or the Selling side of the graph.
5. **First render.** `search-sort` filters and sorts, and `trade-renderer` renders
   the rows into the virtual list (ADR-007; an ARIA grid with
   `aria-rowcount`/`aria-rowindex`, the header is row 1). The renderer owns
   the table's frame: its column header is drawn with whatever the table
   shows first, and every message in place of the rows ("No trades found",
   the data loader's "Couldn't load shop data" and its "Loading…" on Retry)
   goes through `renderer.showMessage()`, one row under that header. The search callback
   also runs the watchlist's price alert check. When the data is the service
   worker's stored copy, whatever needs current data (an opened cart link)
   waits for the refresh that follows at once
   (`data-loader/startup-tracker.ts`, ADR-026).
6. **After the first load** the app prefetches Leaflet, the maps, the biome
   rules, the exchange rates, trade details, watchlist and context menu
   chunks when idle,
   registers the service worker (production builds), starts telemetry, and
   (with `historyUrl`) the history updates: trend arrows and new trades.

**Refresh.** `createVisibilityPoller()` (`polling/visibility-poller.ts`) runs
a refresh every `dataRefreshMs` while the page is visible, never two at once,
each aborted after `DATA_REFRESH.FETCH_TIMEOUT_MS` (30 s); `refreshShopData()`
shares an in-flight refresh. The loader fetches with `cache: 'no-cache'`, so the browser revalidates with
the stored `ETag`; an unchanged list is a 304, and the loader skips everything when the
validator or the body equals the last one. The Worker's answers carry
`public, max-age=0, s-maxage=…`: the edge answers every tab's polls for up to
15 s without running it, with a 304 when the browser's `If-None-Match` still
matches (the edge evaluates it itself), and data is never older than that (ADR-040). Otherwise steps 3–5 run again,
trades the refresh added join the new trades
(below) and the price alerts
are checked. While hidden the poller pauses, or polls every 5 min when an
item has alerts on and notifications are enabled (ADR-030). Coming back
online refreshes at once. The freshness line is only shown when it matters: "refresh failed" (stale) after a failed refresh, and
"Offline · shop data from …" for the service worker's stored copy
(`data-loader/data-source.ts`); otherwise it is hidden (the text stays in the DOM).

## Search

- Two queries: *Buying* (result item) and *Paying* (cost items). Matching
  ignores spaces/underscores and word order; a quoted query
  (`"emerald"`) matches whole names only (`search/query.ts`,
  `search/text-match.ts`, `search/trade-filter.ts`). A term with a leading
  `-` (`-netherite`, `-"map art"`) leaves out what it would match in its
  field, enchantments included (`search/exclusion.ts`, ADR-042).
- Both queries also match the real enchantments of gear and enchanted books
  (`enchantments.ts`; a custom item's glint-only enchantment is not one),
  alone or with the name ("elytra mending", "unbreaking 3", "unbreaking
  iii"; `search/enchant-match.ts`). Words that are part of an enchantment
  name name it ("protection" also Fire Protection); a level after them must
  be the exact level of one enchantment whose name starts with them
  ("unbreaking i" is not Unbreaking III, "efficiency 1" not Efficiency V
  with Mending I); other words must be in the item's name. The same
  decision filters and picks what to highlight. They are labelled once in
  the shop data worker (`Trade.enchantments`, `costEnchantments`), so the
  name tables stay out of the initial bundle (the lazy item details use
  them too). The item cell lists them abbreviated
  ("Mending · Unb III"); the ones the query names come first, in full and
  highlighted. The feed exports no stored
  enchantments for enchanted books (`enchant` is `{}`, no lore), so those
  cannot be found by enchantment.
- The search scope (lenses, biomes, shop/owner, trade filters and the price change, ADR-023) is
  chosen from each field's menu (`quick-search/`: `menu-model.ts` is the pure
  model, `menu-listbox.ts`, `menu-list.ts`, `menu-view.ts` and `menu-keys.ts`
  the DOM, open list and keys, `menu-accept.ts` what a pick does,
  `autocomplete.ts` the combobox (its own chunk, behind `lazy-autocomplete.ts`), `field-menu.ts` the offers, built from
  sections: `filter-menu.ts`, `biome-menu.ts`, `shop-menu.ts`), shown as pills
  (`scope-pills.ts`) and held by `searchScopeStore`. Lenses and biomes match
  on item IDs (`search/lenses.ts`, `search/biomes.ts`; the biome item rules
  are a lazy chunk) and intersect (`createItemScopeMatcher`); the whole
  search state is mirrored in the URL (`url-sync.ts`, `search/scope.ts`).
  While typing, the results follow every key; the open list (suggestions
  and its counts) follows once the keys rest for `QUICK_SEARCH.MENU_REST_MS`
  (a key that acts on the list, Enter or an arrow, brings it up to date
  first). Its counts reuse the last search's matches when the part they
  leave out isn't set (`createSearchMatcher` in `search/search-sort.ts`).
  Categories left out of Buying (`excludedLenses`, `?notlens=`) are ticked
  under *Exclude categories ›* and shown as "not Map Art" pills
  (`quick-search/exclude-menu.ts`, a lazy chunk like the toasts of
  `app/hidden-shops.ts`, ADR-042).
- Hidden shops and owners (row menu → *Hide this shop* / *Hide all shops of
  …*) are a personal view kept by `hiddenShopsStore` (localStorage; loaded
  at startup only when something is hidden, `app/hidden-shops-setup.ts`): the
  search leaves them out (unless the shop filter picks them), the Buying
  menu lists them under *Hidden shops & owners ›* to show again, the price
  alerts, flips, bulk buy plans and the cheaper cart skip them (`isHiddenTrade`, `whenHiddenShopsKnown`), the
  cart and route keep what was added, and the
  shop data worker never sees them, so prices and the Deal % don't change
  (`search/hidden-shops.ts`, `search/hide-shop.ts`, `app/hidden-shops.ts`, ADR-042).
- Recent searches open both field menus: a "Recent" row of pills, each
  restoring a search's terms and pills (Delete or its ✕ forgets it). A search
  counts once it is made, not per keystroke: Enter, a closing pick (item
  name, shop, biome), a click in the results, or results unchanged for
  `RECENT_SEARCHES.SETTLE_MS`. The rules (equal searches move to the front, a
  search that soon adds letters to the newest replaces it, a cap) are pure in
  `search/recent-searches.ts`; `recentSearchesStore` keeps them as URL
  queries; the menu rows and timer are the lazy `recent-menu.ts`, wired by
  `app/recent-searches-setup.ts`. An open menu keeps the rows it opened with
  (a search kept meanwhile shows next time); a redraw keeps the highlight on
  the same row (`keepHighlight()`), or a forgotten row's neighbour.
- **Nearby** (ADR-043): a scope part `nearby` (`?near=me-1000`,
  `search/nearby.ts`) keeps the shops within a radius of spawn or of "me",
  the player named for live navigation. While it is on, the Dist column, the
  distance sort and the Dist header's tooltip measure from the same origin
  (`app/nearby-setup.ts`, `getDistanceOrigin()`). Everything beyond the radius
  check (where "me" is, the words for it, the submenu) is the lazy
  `nearby-runtime` chunk (`app/nearby-runtime.ts`): `myPositionStore` holds the
  live and last-seen position, and while Nearby measures from a named player
  the `my-position-tracker` chunk follows them in the shared player feed,
  throttled to one position per `NEARBY.UPDATE_MS` and at least
  `NEARBY.MIN_MOVE_BLOCKS` of movement, since each position re-runs the
  search. Offline, "me" is where the player was last seen, else spawn; the
  pill and the tooltips say which.
- Admin shops (owner `ADMIN_SHOP_OWNER`) are the owner filter "Admin shops",
  pinned under "Browse by" with counts that follow the search
  (`createSearchMatcher('shop')`). Their stock is unlimited, so ranking uses
  `getRealStock()` (`search/shop-filter.ts`, ADR-024). Besides the mapper's,
  they include the shops players added from the game mod (`POST /shops` of the
  sync Worker, kept by its `ShopReports` Durable Object and published to the
  shops Worker's KV at most every 5 minutes, merged in by
  `workers/shops/reported-shops.ts`, ADR-048).
- Sorting supports several columns at once (`search/sort-results.ts`, pure).
  Search input is debounced to one search per animation frame.
- Ctrl/Cmd+click, Shift+click (or Ctrl+Space, Shift+arrows, Ctrl+A on a
  focused row) select rows (`trade-selection`). Right-clicking or
  long-pressing a row opens the context menu (lazy view), which copies the
  coordinates, a chat sentence or an advertisement for the selected rows; the
  text is built by `trade-share.ts`. With one trade it also lists the sold and
  cost items (a filled shulker box as its most plentiful contents), each with
  an "Open wiki" link (new tab, built from the item type) and Buy/Sell buttons
  that search the item by its exact name in the Buying or Paying field, disabled
  when that search would find nothing
  (`wiki-link.ts`, `quickSearch.searchItem`). The trade details dialog links
  a shulker box's contents to the wiki the same way.
- **Buy and sell in bulk** (ADR-041): each search field has a bulk button
  before its ✕ (in `index.html`), shown while the field's text has results
  (`updateBulkButtons()` in `app/search-setup.ts`, from the result count
  alone, so typing costs nothing). Its click loads the lazy
  `bulk-trade-dialog` chunk (`app/bulk-trade.ts`), which tells the items of
  the field's current results apart (`bulk/bulk-variants.ts`, pure: the sold
  items for Buying, the cost items the query names for Paying) and opens the
  dialog on the best match, with chips to pick another. It asks how many (a
  stepper, in items, stacks or shulker boxes). **Buy in bulk**: the pure
  planner (`bulk/bulk-plan.ts`) fills the need from the tradable offers paid
  in currency (core currencies and the currency lenses; goods only when
  nothing else sells the item), cheapest per unit in one reference currency
  (`bulk/bulk-rates.ts`, converted at the exchange rates restored by
  `app/restored-valuation.ts`), in whole purchases within stock. **Sell in
  bulk**: `bulk/bulk-sell.ts` (pure) sells the amount to the trades that take
  the item and pay in the chosen payout currency ("Get paid in" chips: the
  currencies its buyers pay in, most buyers first, or "Any currency" at the
  exchange rates), best paying per unit first, in whole trades
  within what each shop can pay (`bulk/bulk-piles.ts`: its stock, and its
  pile of what it pays with), and says what no buyer takes. The dialog lists
  one row per shop (its name opens the shop map) with the texts of
  `bulk/bulk-summary.ts` and `bulk/bulk-sell-summary.ts`; **Add to cart** in
  its footer sets the cart quantities for the Route tab.
  The buy planner takes a list of needs, so a material list can use it too.

## Cart, route and navigation

- `cartStore` keeps trades and quantities (localStorage). The cart dialog
  aggregates a shopping list and computes a route (`cart/cart-route.ts`,
  `route-timeline.ts`).
- **Copy route**: the Route tab's Chat and Coordinates buttons copy the stops
  not yet complete, in route order (lazy `cart/route-copy.ts`; text in the
  pure `cart/route-text.ts`). Chat is one message within Minecraft's 256
  characters (`MINECRAFT_CHAT_MAX_LENGTH`), with "+N more" for stops that do
  not fit; Coordinates lists every stop with its other-world equivalent. The
  buttons are disabled while no stop is open.
- **Copying** (ADR-031 §5a): every copy action (share links, the route, the
  row menu, Sync's pairing link) goes through `copyText()`
  (`dialogs/copy-dialog.ts`); when the browser refuses the clipboard, a
  modal shows the text selected in a read-only field with a Copy button,
  and gives the focus back to what copied when it closes.
- **Removing lines** can be undone: a line's remove button (a bin, set apart
  from the quantity buttons) and Clear Cart go through the lazy
  `cart/cart-undo.ts` (`useCartUndo()` in `cart/cart-actions.ts`; prefetched
  when the cart opens). It snapshots the cart and route progress before and
  after the removal and shows a toast whose **Undo** puts back exactly the
  removed lines, with their quantities, places and collected stops
  (`cart/cart-restore.ts`, pure). A line taken down to 0 with − stays
  (greyed) until the dialog closes.
- **Share links** (ADR-031): the Share button puts the cart in a
  `#cart=1z.<base64url deflate-raw JSON>` fragment (`1j.` without
  `CompressionStream`). Opening one always asks first: the import dialog
  matches the link's trade keys with current trades, offers replacements for
  changed prices and lists trades no longer sold. Limits are in
  `cart/share-limits.ts`.
- **Cheaper cart** (ADR-041 section 6): when the cart dialog opens, the lazy (prefetched)
  `cart-lazy` chunk (`app/cheaper-cart.ts`, `cart/cheaper-cart-notice.ts`)
  turns the cart into needs per item and plans them all with the bulk buy
  planner (`bulk/cheaper-cart.ts`, pure), cheapest in the currency the cart
  pays in, with offers paid in currency (as the bulk buy dialog); sales
  in the cart (goods handed over for currency, from Sell in bulk) are no
  items to buy and stay out. A
  one-line notice at the top of the Cart tab says what share the swaps save
  ("Save 40 % on 1 item"), or that items of the cart can no longer be
  bought in full (looked up by key in the current data); **Review** lists
  one row per item (texts from `bulk/cheaper-cart-summary.ts`, pure), one
  button makes the swaps ("Swap 1 item", "Swap all 3 items", plus a Swap
  per row when there are several), × hides the suggestion, and the toast's
  **Undo** puts the old cart back. Only the same item replaces a line: a
  plain item (or its block or an unnamed box of it), else the exact stack
  (`bulk/bulk-item.ts` `getSoldStack()`). Nothing is compared before
  `dataLoader.whenFresh()`, so the service worker's stored copy never
  suggests a swap; after that it compares again on cart changes and new
  shop data (`App.onShopData`) while the dialog is open on its Cart tab.
- Routing (`src/routing/`): distances are normalised to overworld coordinates
  (nether × 8, ADR-008); the order is nearest-neighbour improved by 2-opt
  (ADR-004), after the stops whose cart items carry a place in the route
  order (`step`: a flip or trade chain added from the exchange rates
  dialog, in its own order; `cart/cart-order.ts`, `cart/route-order.ts`,
  ADR-047). The Route tab says how many stops come first and offers
  "Shortest route" to sort them all by distance again. A dynamic route starts
  where the player is, or was last seen while navigating, else at spawn
  (`getRouteOrigin()` in `cart/cart-route.ts`): the Route tab, its copy, the
  navigation map and a static route planned now list the stops in the same
  order.
- Live navigation (`src/navigation/`) follows the player from the shared
  player feed, smooths the position with a spring-damper
  (`stores/player-position-service.ts`, ADR-011), marks the next stop done
  once the player has stood within `ARRIVAL_DISTANCE` (4) blocks of it for
  `ARRIVAL_DWELL_MS` (5 s; `contracts/route.ts`, ADR-050; a stop put back
  while the player stands at it stays open until they leave it once:
  `navigation/nav-arrival.ts`), and
  recalculates the route every 10 blocks walked. A stop ticked off is
  bought: `app/navigation-handlers.ts` listens to the progress and takes
  ticked-off stops out of the cart (`removeBought()` in the lazy
  `cart/cart-undo.ts`, with an Undo toast), and the sync server does the
  same for a tick from any device (ADR-050, `docs/sync-protocol.md`).
  `navigationStore` holds the
  plain and persisted navigation settings (player name, mode, view world) and
  `routeProgressStore` the progress along the route (stops collected, current
  stop; synced between devices); the runtime state (map, layers, frame loop,
  feed subscription) is `navigation/nav-state.ts`, and what one navigation
  learns while it runs (the tooltip's shop, the arrival and held stops, where
  the route was planned from, the game's report) is its session
  (`navigation/nav-session.ts`, ADR-065 §5): new at each start, ended with
  its timers at End route. The nav map shows every
  stop of the viewed world, completed ones included (`currentWorldRoute`;
  `currentRoute` is the open stops), and is rebuilt whenever its world differs
  from the view world. The view mode and a manually chosen view world are
  restored at startup (`navigationStore.loadView()`).

## Maps and tiles

Leaflet is loaded on demand (`src/map/leaflet.ts`), and so is the code of
both maps: one `maps-lazy` chunk (`app/maps-lazy.ts`), prefetched after the
first load and otherwise loaded when a map opens, navigation starts or the
cart's Route tab shows (`createShopMap()` in `app/dialogs-setup.ts`,
`createNavigation()` in `app/navigation-setup.ts`). Two maps exist: the shop
map dialog, which is the results map (`map/shop-map-dialog.ts` with `-session-view` (one map session: map, tiles, dots, players), `-tiles`,
`-markers`, `-groups`, `-players`, `-info`), and the navigation map (`navigation/nav-map.ts` with
`nav-map-tiles`, `nav-route-layers`, `nav-next-stop-line`, `nav-player-marker`), shown in the Route view while navigating
(`app/route-view-setup.ts`: its tab shows from Start to End route; leaving the view keeps
navigating). The Route view tells navigation when the map shows and hides (ADR-065): hidden, it
neither moves nor loads tiles and its frame loop stops; a new map (start, portal, world toggle)
draws the route and the player's layers and gets its first view when it shows, on the player
when following them, else fitted to the route. The app moves a map only through
`map/map-camera.ts` (`moveAsApp()`, `setViewAsApp()`); any other move is the user's
(`onUserMove()`), which hands the navigation map to them (manual mode) whatever the gesture. The
stops' markers are kept by stop and updated in place as the route changes
(`navigation/nav-stop-markers.ts`), and the dashed line to the next stop is one polyline per map
(`navigation/nav-next-stop-line.ts`, ADR-065 §6): it starts wherever the player's marker is drawn,
moved with it in the same frame as it glides, and its end moves only when the next stop changes. Both use
`CRS.Simple` with coordinates relative to a centre tile (`lat = -z`,
`lng = x`). Each opening of the shop map is a session: closing the dialog
stops its listeners, player feed and frame loop and removes the map with
`removeMap()`. A session keeps its map and tiles while it shows one world;
what it shows (dots, placed things, the Nearby circle, players) changes in
place through `MapSession.show()`, so the Map view's layers, the shop
data's refresh and a search never rebuild the map, fetch its tiles again or
move it (ADR-061). It is fitted again only when the player's search finds
other shops (`views/map-draw.ts`) or on the Layers menu's Show all.

The dialog shows the **results map** (ADR-043): in the Map view (ADR-058),
opened with `show()` in the page instead of as a modal, fitted to the
results (`showResultsView()`, drawn again a moment after the search
changes) or on one shop, selected and zoomed in on its neighbourhood in its
world, from a trade row (click or Enter, `Views.show('map', shop)`; the shop
keeps its dot and world even past the cap, and is selected again when its
world shows again). In the page it is a rectangle as wide as the trade table
and down to the window's foot; Back and the tabs go back to the view
before (a view has no ✕, and Escape never leaves a view: it only closes
modals and menus). A route stop, a flip, a plan's shop and the places of a
picture or collectable open the same in-page Map view (`openShop()`,
`openPlaces()`), focused on what they show, and Back returns to where they
were opened (`app/map-view-setup.ts`). It has one dot per shop of the current results (`map/result-shops.ts`,
every shop, uncapped), white for a player's shop and black for an admin shop, the Nearby
circle while that filter is on, one world at a time with a toggle, and the
selected shop's matching trades with + buttons for the cart
(`map/results-map.ts`, `renderResultShopInfo()`). A title names the search;
dots that would overlap (except the selected shop's) are drawn as one with a
count (`map/dot-groups.ts`, `map/shop-map-groups.ts`), and players sit faintly beneath the shops, in a
neutral grey so they never pass for a shop. A click on a dot (with a
count too, which also zooms in) selects its shop; a click on the map's ground
selects nothing (`map/shop-map-selection-view.ts`).

Tiles come from a Squaremap zoom pyramid:

```
{baseUrl}/tiles/minecraft_{world}/{zoom}/{tileX}_{tileZ}.png
blocksPerTile = 512 × 2^(8 − zoom)      zoom 8: 512 blocks (detail) … zoom 4: 8192 blocks (overview)
tileX = floor(blockX / blocksPerTile)
```

- `map/tile-layout.ts` maps app pyramid levels 0–4 to server zooms 4–8 and
  builds URLs; `map/tile-pyramid.ts` places tiles on a map and finds the ones
  covering a view; `tile-coords.ts` is the single source of truth for tile
  maths.
- `map/tile-loader.ts` adds each tile once per map as an image overlay. The
  server answers 200 with an empty body for unrendered tiles; those fail to
  decode and are removed.
- Only visible tiles are requested (plus a prefetch of the zoom target), and
  the browser HTTP cache handles reuse (ADR-009, ADR-010;
  `tests/tile-requests.spec.ts` guards the request budget).
- World ids: data `world`/`world_nether`/`world_the_end` →
  `overworld`/`the_nether`/`the_end` (`getWorldId()`), tile path
  `minecraft_{id}`.

## Live players

`map/player-feed.ts` (lazy, loaded with the maps by `player-feed-loader.ts`)
is one feed per page, shared by the shop map and live navigation (ADR-027).
The first subscriber opens an `EventSource` on the players Worker's
`/stream`, which sends a snapshot only when the players changed, a `ping`
after 10 s without an event, and ends after 30 s (the browser reconnects with
`Last-Event-ID`). The feed falls back to polling every
`squaremap.playerRefreshMs` when the stream is missing, silent or broken, and
retries the stream after a minute. It closes while the page is hidden. Each
update goes to `playerPositionService.pushSample()` (ADR-011). The Worker
shares one upstream request per second per isolate, asks Cloudflare to share
it within a data centre, and its JSON list is cached at the edge for a second;
streams are never cached (ADR-040). Positions the game mod reports through
device sync (`map/player-presence.ts`, ADR-045) go over the map server's for
15 s, or until the mod says the player is gone: a reported position is
delivered at once, marked as the game's (`player.game`: how the player
travels, their speed, the shop they look at), and a player the map server
hides is added, so live navigation and Nearby follow the mod's exact
position and say so ("Position from the game", "Steve (in game)"). The
navigation map then shows how the player travels and rings the shop they
look at (`navigation/nav-game-extras.ts`, loaded the first time the game says
either).

## New trades

One set (`data-loader/new-trade-keys.ts`, pure, ADR-034) drives the 🆕 rows
and the "New (24 h)" filter: the history Worker's `/new-trades`, plus the
trades a refresh added during the visit. Without a history Worker, or while
it fails, only the latter are new. The browser keeps no snapshot of earlier
visits: the daily deals dashboard that compared with one is removed, and
`stores/obsolete-storage.ts` deletes its localStorage keys on load. Its jobs
are done by the "Price change › dropped" filter (price drops), the watchlist
with its price drop alerts (watchlist deals) and the "New (24 h)" filter.

## Watchlist and price drop alerts

The watchlist (`favoritesStore`) holds items, each with an alert flag that is
on unless turned off. A trade row's ★ watches its item or stops watching it at
once (`favoritesUI.toggleFavorite`); the ⭐ header button next to the cart opens
the dialog (a lazy chunk) to add items by name, rename, remove and turn bells
off, and its badge counts the items. After the first load, every changed
refresh and every watchlist change,
`favorites/alert-trigger.ts` loads the notifier (lazy, only once an item has
alerts on), which finds the cheapest offer per watched item and currency with
`price-alerts.ts` (pure), compares it with the reference prices in
`alertPriceStore` (an alert from 5 % cheaper) and delivers it
(`favorites/alert-delivery.ts`, shared with the flip alert): a toast, a short
sound (`alert-sound.ts`, Web Audio) and, if the user enabled them, a system
notification, in front or hidden (through the
service worker when there is one). A notification click makes the service
worker post `open-search` to the page (ADR-030, ADR-035).

## Bargains

The Opportunities dialog (header button with a rising arrow; until 2026-12 the
Flips dialog) opens on its Bargains tab (ADR-059): `getBargains()`
(`app/bargains-data.ts`) runs `findBargains()` (`valuation/bargains.ts`,
pure) on the page over all trades, without hidden shops: per item and
currency the cheapest offer, compared with the median of the other owners'
cheapest prices, kept when it is 15 % below, sells a currency or an item worth
2 diamonds, and saves 5 diamonds a use at market value (at most what it gives
is worth); the most saved first. `dialogs/bargains-panel.ts` draws a card per
bargain (saving, trade at its shop, usual price); "+ Cart" adds the trade.
Each of the dialog's three tabs (Bargains, Round trips, Chains) is drawn the
first time it shows.

## Trade chains

The Opportunities dialog's Chains tab (ADR-047) finds sequences of up to 20 trades
that turn a currency into more value, without asking where to start:
`scanChains()` (`valuation/chain-scan.ts`, pure) runs `searchChains()`
(`valuation/chains.ts`, a beam search that yields after each trade; the
chain and its trade graph are `chain-model.ts`, the ranking
`chain-ranking.ts`) from
the currencies players hold (`valuation/chain-lookups.ts`: diamonds,
emeralds, coins, bank notes, tickets, certificates, netherite) at budgets of
1 to 64 diamonds' worth and ranks all chains by their profit. The scan is
about a minute of work: `app/chains-data.ts` splits the starts between up to
4 module workers (`app/chain-scan.worker.ts`, Trusted Types policy
`chain-scan-worker`), each restoring the valuation from the price tables, and
merges what they post (trades travel as indexes); without workers it runs on
the page in 40 ms slices with a narrower beam. The tab watches the job
(`dialogs/chains-panel.ts`: a progress bar, the most profitable chains so
far and a refresh button that scans again); it goes on when the dialog
closes and is kept until the shop data changes.
Currencies count at their sell rate (what shops pay in emeralds), so the
profit can be cashed in; hidden shops are left out (`isHiddenTrade`). "+ Cart"
adds every trade with its uses.

## Flip alert

The Opportunities dialog has a bell in its header (`dialogs/flip-alert-toggle.ts`), off by default,
"Alert me when the top 3 flips change"
(`stores/flip-alert-store.ts`, ADR-044). While it is on, every changed refresh
(after the fresh data and the hidden shops are known) groups the flips of
`getFlips()` (`app/flips-data.ts`) as the dialog's cards
(`valuation/flip-groups.ts`: the same deal at several pairs of same-named
shops is one card), takes the first three, compares their identities
(`getFlipIdentity()`: the two shops by name and owner and what they swap) with the last check's
(`favorites/flip-alerts.ts`, pure) and announces what entered or left the same way as a price drop (toast, sound, system notification). The check rides on
the watchlist chunk's alert check (`favorites-dialog.ts`) and loads
`app/flip-alert-notifier.ts` only while the option is on. A notification click
posts `open-search` with a `?flips=1` URL, which opens the Opportunities dialog on its Round trips tab
(`isFlipsAlertUrl()`).

## Price history

- **Snapshot job** (`scripts/history-snapshot.ts`, `history-snapshot.yml`,
  hourly): runs the app's valuation code in Node on the live feed, with
  settings read from `public/` (`scripts/pipeline/pipeline-settings.ts`), summarises
  each (item, currency) pair (`valuation/market-summary.ts`) and writes only
  changed rows (`valuation/history-diff.ts`) to D1 over its HTTP API (batched
  statements, a timeout and retries with backoff for transient failures, and a
  time and size bound on the feed download: ADR-029 §3). It also
  records the in-stock trades that appeared or went, keyed like the rows
  (`scripts/history/trade-seen.ts`, ADR-034), and the shop deals for the game
  mod (`scripts/history/shop-deals.ts`, ADR-046), before the snapshot row,
  and after it signs the new map art pictures for the Map Art page's Similar
  order (`scripts/history/map-signatures.ts`, ADR-049 §14) and finds their
  near copies, pixel by pixel among the 40 most alike by signature, for the
  page's stacks (`scripts/history/map-twins.ts`, ADR-049 §17).
  Before the migrations ran it ends with a notice instead of failing.
- **Worker** `workers/history`: read-only `GET /history?item=&currency=&days=`
  (`routes/history.ts`; the route table in `index.ts`, the daily run in
  `retention.ts`),
  `GET /trends` (every pair that moved at least 3 % since the previous
  hourly snapshot, and over the last 24 hours and 7 days, `trends.ts`), `GET /new-trades` (trades that appeared
  in the 24 hours up to the latest snapshot, `new-trades.ts`), `GET /shop-deals` (every shop's tradable
  offers with their Deal % for the game mod, the stored JSON served unparsed, `shop-deals.ts`,
  [shop-deals.md](shop-deals.md)) and the map art pictures (`GET /map-art`, see Map art pictures), cached at the edge (Workers Caching) and in the browser (ETag per
  snapshot); an hourly Cron (:40) prunes points older than two years, the pairs that vanished before then and trades
  gone for 30 days (in its 03:xx
  UTC run) and, with the `GITHUB_DISPATCH_TOKEN` secret, starts the snapshot
  workflow when GitHub's schedule left the current hour without a snapshot
  (turning it on first when GitHub turned it off for inactivity;
  `keep-alive.ts`). A second run in an hour writes nothing, new trades included;
  a run that failed before its snapshot row is completed by the next one.
- **UI:** with `historyUrl` set, the trade details dialog loads the
  `price-history-view` chunk and draws the 30-day median, low/high, the
  row's 1-hour change and the 24-hour and 7-day changes
  (`history/history-client.ts`, `price-trend.ts`, `sparkline.ts`).
  Errors and empty answers hide the section (ADR-029).
- **Trend arrows:** after the first data load, `app/history-updates.ts` loads
  the `history-lazy` chunk, which fetches `/trends` and turns each change
  into an arrow with its percentage (`RowTrend`, e.g. ▼12%) in
  `stores/trend-store.ts`; the renderer then renders the visible rows again
  (`refreshRows()`). While the page is visible it fetches again about 22
  minutes after the next snapshot's hour (`snapshot-updates.ts`,
  `trends-schedule.ts`), backs off
  10–30 minutes while that snapshot is late, and drops trends more than two
  hours old, all on the server's clock (from the `Date` header). The trade
  details fetch the history for the row's snapshot (`at=`), so the heading
  and the chart never show different snapshots. A row reads its pair's arrow with `getRowTrend()`
  (`rendering/trade-row-status.ts`, the pair of `getPairPrice()`): the last
  hour, or the window of the price change filter while it is on, and the
  arrow opens the trade details like the ℹ button. Failures leave the rows
  without arrows.
- **Price change filter** (ADR-023 §7): `search-sort` keeps the trades whose
  pair moved the chosen way over the chosen window (`trendStore.forTrade()`);
  the Buying menu's *Price change ›* submenu (`quick-search/price-change-menu.ts`)
  counts each choice, and new trends run the search again while it is on. `/trends`
  also says when the history started (`since`): windows the history is too young
  for are greyed out with the time they open (`search/price-window-availability.ts`).
- **New trades:** the same chunk fetches `/new-trades` on the same schedule
  (`history/new-trades-client.ts`) and hands the keys to the data loader's
  new trades (see New trades above); an answer more than 6 hours old is
  dropped, leaving only the trades that appeared during the visit (ADR-034).

## Map art pictures

ADR-049, [map-art.md](map-art.md). The game mod keeps the map art pictures
the server sends it (inventory, item frames, trade windows), links each to a
listed shop's `FILLED_MAP` or `BUNDLE` offer (by the shop deals' `type` and
`name`) and, when the player asks, sends one with `POST /map-art` of the sync
Worker. The Worker checks it is a picture (16,384 known colour indices,
`contracts/map-colors.ts`) and writes it to the history database
(`workers/sync/map-art-reports.ts`, migration 0006): published from the
trusted accounts of `TRUSTED_SHOP_REPORTERS`, pending otherwise. The history
Worker serves `GET /map-art` (the index by shop and item),
`GET /map-art/<hash>` (a picture, immutable) and `GET /map-art/signatures`
(the pictures' colour signatures, the order of the Art view's photos), and its daily retention drops
what nobody reported for 180 days (`workers/history/retention.ts`). The index
is stored on write (ADR-055, migration 0015): triggers mark it dirty, a GET
rebuilds a dirty index at most every 5 minutes (`map-art-index.ts` builds
it, `map-art-index-store.ts` stores it in parts under D1's 2 MB row limit)
and otherwise reads 1–4 rows; the routes are in `routes/map-art.ts`.

- **Rows:** after the first data load the `history-lazy` chunk loads the index
  once (`map-art/map-art-rows.ts`, `map-art-client.ts`; when it can't be had
  then, the rows wait for the next load that succeeds, `whenMapArtIndexLoads`,
  ADR-067 §4) and replaces the rows'
  check and opener (`map-art/map-art-marks.ts`, the only part in the initial
  bundle): a map art row gets a picture icon after its name that opens the
  picture in the Map Art viewer, greyed on a filled map (or a bundle of maps a trade window showed) nobody sent yet; a bundle nobody sent takes the pictures of its name hanging near its shop.
- **Trade details:** for a trade that gives a filled map or a bundle, the
  dialog loads `map-art-view` and draws the pictures on canvases from the
  game's palette, a bundle's maps as a grid in slot order. Without pictures
  the section stays hidden.
- **Map Art view:** linking is optional, so every picture is in the index's
  `gallery` (migration 0007, `map_gallery`). Its tab (ADR-058), enabled by
  the `history-lazy` chunk, shows the Map Art view at `#map-art`
  (`map-art/map-art-page.ts` wiring, its pure state in `map-art-page-state.ts`
  and its frame in `map-art-page-view.ts`; `map-art-cards.ts` and `map-art-viewer.ts`,
  loaded on demand: the rows show the view through an opener they are given,
  `map-art-page-loader.ts`; another tab or Back leaves, and the address opens it
  directly): in place of the trade table, as wide as it, under the search. It
  follows the search: the gallery is built from the search's trades, In
  shops shows the pictures they sell, All also every other picture
  the search's Buying side names (its text, and only the Map Art category),
  Placed those of them that hang in an item frame.
  The pictures as photos in justified rows, newest first, no text,
  a faint tag on those for sale (to their trades in the Trades view,
  as Collectables' `N trades →`); a click opens one full screen (the
  viewer, `#map-art-dialog`, ‹ › to the next; a history entry of its own, ADR-063) with its name, **Seen at** the item frames it
  hangs in (the newest 3, the rest behind Show more; each shows on the shop
  map, titled with its name: `openShop`'s
  optional title) and **For sale** every trade that sells it, with its shop
  and + Cart, under a heading with the same `N trades →`; hidden shops are left out. The photos are always by
  colour (the signatures load with the index, `map-art-similarity.ts`,
  `map-art-seriation.ts`; each group of like photos starts a new line under
  a line with its count and colours, `map-art-grouping.ts`; trusted players
  drag photos between groups in Arrange mode, `map-art-group-edit.ts`,
  `GET /map-art/groups`, ADR-049 §14, §15). Near copies stack as one photo,
  the original in front with ×N, before the order and the groups
  (`map-art-stacks.ts`, the pairs the job found coming with the signatures);
  the viewer steps through a stack's copies and marks what differs
  (`map-art-differences-view.ts`), and trusted players unstack or stack
  photos in Arrange (`map-art-stack-view.ts`, `POST /map-art/stacks`, ADR-049
  §17). S / M / L set their height
  (in localStorage, read only by this chunk). The bar (and
  Collectables') scrolls away with the photos and comes back under the
  search, which does the same on every view and screen, when the page
  scrolls up a little (`rendering/top-bar-view.ts`, ADR-058 §6, its heights,
  background layer and the content's clearance ADR-060); on a
  phone the filter reads Shops / Placed / All. Placeholder photos
  shimmer while the index loads (`.view-placeholder`, shared with the
  Collectables view's placeholder tiles); the photos are drawn 120 at a time, the next
  batch as the end nears the view (`map-art-batches-view.ts`), and each
  picture is drawn as it scrolls into view, its photo shimmering until then
  (ADR-049 §10). Drawn again (new shop data, an arrangement, the view shown
  again) the view keeps each photo it showed, painted, and as many as it showed:
  lit keys them by picture, and only a new filter or search starts at the top
  (ADR-064); Arrange mode's picks stay while their photos show. Maps seen side by side on a wall (`POST /map-art/piece`,
  migration 0008, the index's `pieces`) show as one larger picture, there and
  in the trade details of its maps. The frames come from the mod
  (`POST /map-art/seen`, migration 0009 `map_place`,
  `workers/sync/map-art-places.ts`): up to 10 per picture, newest first.
  A trusted account's paired browser can arrange maps by hand (Arrange on
  the page: pick pictures, drag their maps into a grid, `map-art-arrange*.ts`
  (its templates in `map-art-arrange-view.ts`),
  `#map-art-arrange-dialog`), fix a larger picture's layout, or remove it,
  through the sync Worker (`POST /map-art/piece`, `DELETE /map-art/piece/<key>`).

## Views over one search

ADR-058. The search card's last row holds the view tabs, **Trades · Art ·
Collectables · Map** (and **Route** while navigating; `app/views-setup.ts`, pure parts in
`views/views.ts`): each shows the search's results (`renderer.getResults()`)
its own way, in place of the trade table (`main` is hidden), never wider than
it; the search, pills and header tools stay. The fragment names the view
(`#map`, `#map-art`, `#collectables`, none for Trades) and a tab click is a
history entry (a run of arrow keys along the tabs is one, `tabKeyStep`). The Trades tab works at once; Map (`app/map-view-setup.ts`)
and Collectables are enabled after the first data load, Map Art with the
history updates; each lazy view enables its tab with a `ViewHandler` (show,
hide, searched) and gives a counter for its tab, shown while the search
narrows. A view whose code fails to load undoes the step that chose it, back to the view before, or falls back to the trades for an address that named it
(`Views.fallBack`, ADR-063). The galleries' filter is shared (`views/gallery-filter.ts`):
the search filters them like the trades, pills and all; **In shops** shows
what its trades have, **All** also every unsold item its Buying text,
category and biome name (`app/gallery-search.ts` reads the fields and the
scope), **Placed** those of them players saw placed in the world. A part of
the search only shops can answer (Paying, a shop, Nearby, a price change, a
trade filter) keeps them on In shops (`unsoldBlocker`). A gallery draws again in place (ADR-064):
lit keeps each item it showed (keyed), so new shop data changes only what changed and the place
stays; a new question (`galleryQuestion`: the filter and the search) shows its answer from the top. The Map view has
layers, each on or off in its Layers menu (`map/map-layers-view.ts`, kept on
the device by `stores/map-layers-store.ts`): Players, Player shops, Admin shops, and each gallery
view's items (`ViewHandler.mapLayer`, `PlacedMark`; `Views.mapLayers()` lists
them) in the search's shops, placed, or both (`layerSpots`,
`map/map-layers.ts`). The map loads the layers' items before it draws
(`loadLayerItems`, `app/results-map-view.ts`) and puts each where it is, as
itself (an item's icon, a picture's thumbnail) on a small framed tile, drawn
by the gallery's own code once the tile is in sight (`shop-map-markers.ts`,
`map-art/map-art-placed-view.ts`; ADR-058 §2a); a drawing moves onto the
next markers by its `PlacedMark.key`, never drawn twice (ADR-061). Pressing a tile shows the thing in
its gallery, its filter on the layer's choice (`PlacedMark.open`: a collectable
scrolled into view and lit up, a picture large in the viewer); the maps a
gallery opens from an item's pin draw it the same way (`openPlaces(places,
draw)`), and a tile there closes the map, back to the item.

**Modals that are steps** (ADR-063): a modal the player opens to look at
something (the Map Art viewer) is a history entry, kept by
`app/modal-history.ts`: the entry holds what it shows, beside the state of
the entry it follows (`views/map-entry.ts`, `map-art/map-art-viewer-entry.ts`,
pure). Back past the entry closes it, Back or Forward to it (or a reload on
it) opens it again, and its ✕, Escape and backdrop go Back. Opened with a
step that already made its entry (a picture pressed on the Map view shows
the Art view), it joins that entry: one Back or one Escape returns to the
map. A step out of the modal (the viewer's `N trades →`) leaves its entry
below, so Back returns to the picture. A Back or Forward between entries of
the search shown re-applies nothing (`quick-search/url-sync.ts`): the rows,
the map and the focus stay. The focus given back (a dialog or menu closed,
Back to a view) goes through `rendering/focus-back.ts` (Composition, above), which draws it without a ring
(`.focus-restored`, in the `states` layer, after every component's own).

## Collectables and item textures

ADR-057. The Collectables tab (enabled after the first data load by
`collectables/collectables-page-loader.ts`, which also counts the search's
collectables for it) shows the view at `#collectables`, as Map Art's does. It finds the server's
own items in the trades (`collectable-items.ts`: lore, a glint on an item
that can't be enchanted, or a level above the game's;
the mapping rules of `trade_conversions.json` undone so each item is the
game's again, `collectable-sources-loader.ts`; hidden shops left out) and draws one tile each, like a museum's
case, grouped by what the items are for (`collectable-groups.ts`: the first
group, in its rule order, that has the item, else Other; listed by name, Other last), each under a divider that sticks under the search (.view-divider, shared with Art's groups by Similar)
(`collectables-page-view.ts`, names and lore through
`minecraft-text.ts`), with one quiet "N trades →" that goes to the Trades
view with the item's exact-name search (`QuickSearch.showItemTrades`: the tab the search are one history entry, so one Back returns to the view and the before, ADR-058 §2). The search filters them as it
filters Map Art's pictures (In shops / Placed / All).

The game mod adds the server's items it sees (ADR-057 section 6): its
`POST /collectables` (sync Worker, `workers/sync/collectables.ts`: the same
rules from `src/contracts/collectables.ts`, trusted accounts publish) writes
the history database's `collectable` and `collectable_place`, and the
history Worker serves them as `GET /collectables` (cached ten minutes). The
page fetches it when it shows and merges it into the trades' collectables
(`findCollectables(trades, { seen })`): an item no shop trades says "Seen
in the game", and the item frames an item hangs in are pins to the shop map.

```
public/item-textures.json  (scripts/generate-item-textures.ts: offsets in Mojang's jar, item models)
        │ fetched once with the page, parsed by texture-index.ts
        ▼
card in view ──► itemIcon(): flat layers | cube faces, from the jar
        │
        ▼ texture-loader.ts, six at a time, Cache Storage first
GET client.jar, Range: bytes=offset-… ──206──► local header ► DecompressionStream ► data: URL
        │ not 206 (the CDN sent the whole file) or failed: aborted
        ▼
GET assets.mcasset.cloud/<version>/…/<path>.png  ►  data: URL
        ▼
item-icon-view.ts: layers at the game's pixels, blocks as CSS 3D cubes, the glint masked to the item
```

The index, each texture and what the mods saw are loaded once through
`LoadCache` (`src/load-cache.ts`, as the map art client's index and
pictures): a failure is forgotten, so a card still showing its letter is
drawn when the view shows again online (ADR-067 §4). The Art view's
"Couldn't load the map art" has a Try again button (§5).

## Device sync

Optional (`syncUrl`), ADR-045; the protocol is in
[sync-protocol.md](sync-protocol.md). The Sync button (initial bundle:
`app/sync-setup.ts`) opens the `sync-lazy` chunk's dialog: **Turn on sync**
creates an account with this browser's data, **Add a device** shows a pairing
code with a `#pair=` link and the game command, and a code (or link) joins an
account, replacing this browser's data after naming it. A paired device
resumes after the first data load. What the dialog shows of an account (the
code made for it, its devices, a request's error) is kept with that account's
device id and starts empty for another (ADR-067 §1); a device list that can't
be had says so with Try again, and is asked for again when the socket is back
online (§2). The account's Durable Object tells its connected devices when its
device list changes (`devices`: a device joined with a code, or was removed);
an open dialog lists it again and closes a code a device joined with, and a
code shown expires after five minutes on the device's clock, with New code
(`sync/sync-dialog-state.ts`, ADR-068).

```
stores ─onChange─► sync-stores (adapters) ─► sync-client ─► sync-engine (known, pending, baseline)
   ▲                                              │  ▲                 │ saved: shop-trades-sync-state
   └──── write(desired) ◄─────────────────────────┘  │                 ▼
                                   sync-connection (WebSocket: hello, ops, changes, ack, presence, devices)
                                                     │
                       pvc-sync Worker ─► SyncAccount Durable Object (SQLite entries + device sockets)
```

- **Out:** a store's change is diffed against its baseline (what it showed when
  it last matched the account) and queued as `ops` with a random id; queued
  messages survive a reload and are sent after each `welcome`, except those the
  welcome lists as applied (their acknowledgement was lost).
- **In:** `welcome` and `changes` update the known entries; every store whose
  collection changed is shown `desired` (known with pending on top), after its
  own unsent changes were taken first. Writing a store is flagged, so its
  change event is not taken for the user's.
- **Cart:** waits for `whenFresh()`; trade keys become the trades sold now, a
  changed price is swapped for the current trade (`resolveShare`) and synced;
  a trade not sold any more stays in the account and is listed in the dialog.
  Progress waits for the cart. After the user's own cart changes, and once the
  cart shows the account's, the Route tab's order is published as `route.plan`
  for the game mod.
- **Presence** from the mod goes to `map/player-presence.ts` (Live players).
- The socket pings every 50 s, closes after the page is hidden for a minute
  and reconnects with backoff; it closes when the browser goes offline (the
  dialog says Offline at once) and opens again when it is back online, with no
  tries in between (ADR-067 §3); 4001/4003 (token refused, device removed) turn
  sync off with a toast.

The Worker (`workers/sync`: `index.ts` with the route table, origins and CORS;
`routes/{pairing,devices,shops,map-art,ws}.ts` and `routes/callers.ts`
(tokens, rate limits per account and per network: an IPv4 address or an IPv6
/64, `client-network.ts`; wrong pairing codes from everyone together are
capped at 1,000 per 5 minutes, ADR-045 section 7)) routes by account id to one SQLite-backed Durable
Object per account (`workers/sync/sync-account.ts`; its data is in
`account-store.ts` (the applied `ops` ids, revision and last use, and the
transaction), `account-entries.ts` (entries and tombstones) and
`account-devices.ts` (devices with the hashes of their secrets); `session.ts`
handles a socket's messages), to one `PairingDirectory`, and to `ShopReports`, which
keeps who reported each shop and publishes only those of trusted accounts
(ADR-048). Sockets use the Hibernation API. A daily alarm prunes
tombstones older than 30 days and deletes accounts unused for a year. Tests run
the real Worker on Node's SQLite (`tests/helpers/sync-worker-stub.ts`); the E2E
scenarios (`features/device-sync.feature`) run it as a fake server shared by two
browser contexts and a scripted mod (`tests/helpers/sync-server-mock.ts`).

## Contracts

What another program relies on (ADR-051) lives in `src/contracts/`: the sync
messages and values, device and token bodies, limits (`SYNC_LIMITS`,
`RATE_LIMITS`, `MAP_ART_PACING`), the route's arrival constants, reported
shops, map art reports, piece keys and the index schema, the game's map
palette (`map-colors.ts`) and the shop deals. They import only Valibot and
each other, so the Workers bundle them without the page's code (they also
deploy when `src/contracts/**` changes). `npm run contracts:generate`
(`scripts/generate-contract-schemas.ts`, `scripts/contracts/`) writes
`docs/contracts/`: a JSON Schema per contract, `constants.json` and the
route, cart order and static route vectors, computed again by the website's
code. A test fails when they are stale (`scripts/contracts/contract-files.test.ts`),
and the examples in `docs/sync-protocol/examples/`, `docs/shop-deals/` and
`docs/map-art/` are checked against their schemas
(`src/contracts/contract-examples.test.ts`).
The game mod copies these files and checks its copies against the commit in
its `contract.ref`; when they change on `main`, `mod-contract.yml` opens the
mod's pull request with the new copies (ADR-056).

## Progressive Web App

`src/pwa/service-worker.ts` is built to `dist/sw.js` by
`scripts/vite-plugin-pwa.ts`, which injects the precache list (build output
and shipped public files), the version (SHA-256 over every precached file) and
the shops URL (ADR-026). `pwa/register.ts` (lazy) registers it after the first
data load in production and `--mode e2e` builds.

| Route (`pwa/sw-routes.ts`) | Requests | Strategy |
|-------|----------|----------|
| `navigation` | the scope or `index.html` | precached `index.html` |
| `shell` | precached files of this version | cache first |
| `shops` | `dataUrl`, or `data.json` next to the app | first load: stored copy at once; refresh: network first, stored copy on error, 5xx or 8 s timeout |
| `passthrough` | everything else (tiles, players, history, telemetry, non-GET) | not handled |

A stored copy carries `X-PVC-Stored-At`, so the app knows its age and
refreshes at once. A new version waits until the user accepts the
"A new version is available" toast (`SKIP_WAITING`), then every tab reloads.

## Telemetry

Anonymous real-user monitoring (ADR-028). Only `telemetry/error-buffer.ts` is
in the initial bundle: it keeps up to 10 errors in memory. After the first
data load, with `telemetryUrl` set, the lazy `session` chunk decides with
`consent.ts`: nothing with Do Not Track or Global Privacy Control; errors on
every view, Core Web Vitals on a
25 % sample. The `rum` chunk (and `web-vitals`) then sends one
`sendBeacon` per page view to `/collect` when the page is hidden; `batch.ts`
scrubs messages and keeps only fields from short lists. The build id is the
content hash of the main chunk's file name (`telemetry/build-id.ts`).
Telemetry never reads the URL's hash or query and cannot import stores, the
data loader or search (dependency rule). `npm run telemetry:report` queries
the results. The Worker rate-limits per visitor; when the limiter binding
fails it logs a warning and caps reports at 30 a minute per isolate.

## Persistence

localStorage (validated with Valibot on load; invalid data falls back to an
empty state):

| Key | Content |
|-----|---------|
| `shop-trades-cart` | Cart items, quantities and each item's place in the route order (`step`, ADR-047) |
| `shop-trades-favorites` | Watchlist: per item its alert flag (loaded entry by entry; unknown keys kept, such as the thresholds and target prices of ADR-030) |
| `shop-trades-nav-progress` | Completed route stops (`routeProgressStore`, synced) |
| `shop-trades-route-plan` | The route's mode (dynamic or static) and a static route's order (ADR-050, synced) |
| `shop-trades-map-layers` | The Map view's layers: players, shops, and each gallery's on or off with In shops / Placed / All (`stores/map-layers-store.ts`, lazy, ADR-058 §2a) |
| `shop-trades-nav-player`, `-nav-tab`, `-nav-mode` | Player name (also "me" of Nearby), cart dialog tab, follow/manual mode |
| `shop-trades-my-last-position` | Where that player was last seen, for Nearby while they are offline |
| `shop-trades-nav-view-world`, `-nav-view-world-mode` | World the nav map shows, and whether it was chosen manually |
| `shop-trades-alert-prices` | Reference price per watched item and currency, for the drop alerts |
| `shop-trades-alert-notify` | System notifications for price alerts and the flip alert enabled |
| `shop-trades-flip-alerts` | `on` when the flip alert is on (ADR-044) |
| `shop-trades-recent-searches` | Recent searches (URL query and time), newest first |
| `shop-trades-hidden-shops` | Hidden owners and shops (by place), loaded entry by entry (ADR-042) |
| `shop-trades-telemetry` | `off` when the visitor opted out of reports |
| `shop-trades-sync-device` | This device's sync token and id (ADR-045) |
| `shop-trades-sync-state` | The sync engine: known entries and revision, unsent changes, baselines |
| `debug` | Debug log namespaces (see AGENTS.md) |

The `shop-trades-snapshot*` keys of the removed dashboard and the
`shop-trades-alerts-seen` key of the target price alerts are deleted on every
load (`stores/obsolete-storage.ts`, `OBSOLETE_STORAGE_KEYS`).

Cache Storage (service worker only):

| Cache | Content |
|-------|---------|
| `pvc-shell-<version>` | App shell of one build; older ones are deleted on activate |
| `pvc-data-v1` | The last shop data (one entry, `X-PVC-Stored-At`), kept across versions |

## Lazy chunks

The initial chunk (`index-<hash>.js`) holds what the first render needs;
everything else loads on demand (ADR-021):

| Chunk | Loaded |
|-------|--------|
| `leaflet-src` | Idle after the first load, or when a map opens |
| `maps-lazy` (shop map dialog and results map, live navigation with the route timeline) | Prefetched after the first load; a map, navigation or the Route tab |
| `nav-game-extras` (the game mod's travel icon on the player marker and the ring on the shop the player looks at, with its trades) | While navigating, the first time the game mod says how the player travels or what they look at |
| `biome-rules` | Idle after the first load, a field menu or a biome in the URL |
| `autocomplete` (the field menus themselves: combobox, open list, keys, picks, backdrop) | Starts loading as the search fields are set up; until then the keys act as for a closed menu and the latest opening runs when it arrives |
| `field-menu` (the field menus' rows: categories, filters, biomes, shops and owners, price change submenu) | Starts loading as the search fields are set up, beside the first data load |
| `menu-list` (renders the field menus and the watchlist's suggestions) | Starts loading as a search field is set up; until then a list stays closed and opens when it arrives |
| `scope-pills` | Starts loading with the field menus; drawn once a scope narrows the results (also from the URL) |
| `recent-menu` (recent searches, their store and rules) | First search, or a field menu |
| `exclude-menu` (Exclude categories, hidden shops, their Undo toasts) | First Buying menu, a "not" pill or the hidden-shops hint (ADR-042) |
| `hidden-shops-store` | At startup when something is hidden, or when a shop is first hidden (ADR-042) |
| `exchange-rates-dialog` (the Exchange rates and Opportunities dialogs: rates panel, bargains, flips and trade chains on the Opportunities dialog's tabs; `app.exchangeRates.open('rates' \| 'flips', tab?)`) | Prefetched after the first load |
| `valuation-model` (currency graph, `restoreValuation()`) | With the exchange rates dialog, the bulk dialog or the cheaper cart, or the `shop-pipeline` fallback |
| `bulk-trade-dialog` (bulk planner, buying and selling, its wiring and the items a search names, ADR-041) | The bulk button of the Buying or Paying field |
| `cart-lazy` (cheaper cart notice and the planner, ADR-041; the Cart/Route tabs' slide and swipe) | Prefetched after the first load, so the notice is drawn as the cart opens (ADR-066 §5); else opening the cart dialog |
| `tab-swipe` (tab slide and swipe of the tabbed dialogs, ADR-036; shared by `cart-lazy`, `help-dialog` and the Opportunities dialog) | With any of them |
| `trade-details`, `favorites-dialog`, `trade-context-menu-view` | Prefetched after the first load |
| `help-dialog` (Table, Search and Keys tabs, each a legend of short captions and their samples; content in `dialogs/help-content.ts`) | Pointer or focus on the help button, or its click |
| `price-history-view` | With the trade details, when `historyUrl` is set |
| `history-lazy` (trend arrows, new trades, the rows with map art pictures) | After the first load, when `historyUrl` is set |
| `map-art-view` (map art pictures in the trade details, ADR-049) | With the trade details of a filled map or a bundle, when `historyUrl` is set |
| `map-art-page` (the Map Art view at `#map-art`, ADR-049, ADR-058) | Its tab, which the `history-lazy` chunk enables, or an address with `#map-art` |
| `collectables-page-loader` (enables the Collectables tab and counts the search's collectables for it, ADR-057, ADR-058) | After the first load |
| `collectables-page` (the Collectables view, its icons and the texture fetches) | Its tab, or an address with `#collectables` |
| `toast-view` | First toast |
| `route-copy` | First click on a Route tab copy button |
| `cart-route` (the cart's route and the route optimiser, shared by `maps-lazy` and `route-copy`) | With either of them |
| `cart-undo` (removing a cart line or clearing the cart, with the Undo toast) | Opening the cart dialog, or the first Clear from the cart button's menu |
| `virtual-list-focus` (grid roving tab stop, Home/End/Page keys, ADR-007) | First focus inside the results |
| `player-feed` | With a map, or Nearby from me |
| `nearby-runtime` (position store, origin words, Nearby submenu) | A Nearby filter in the scope, or a field menu opening |
| `my-position-tracker` | Nearby measuring from a named player |
| `share-lazy` (codec, resolver, import dialog, share) | First share, or a cart link in the address |
| `sync-lazy` (device sync: engine, client, socket, store adapters, dialog; ADR-045) | The Sync button, a `#pair=` link, or after the first load on a paired device |
| `alert-notifier` | Once an item has alerts on |
| `flip-alert-notifier` | With the Opportunities dialog, or after a data change while the flip alert is on (ADR-044) |
| `register` | After the first load (production builds) |
| `session`, `rum`, `web-vitals` | Telemetry, see above |
| `shop-data.worker` (+ `shop-pipeline` fallback) | Worker started with the data loader; fallback only without a worker |

## Build and deploy

- `vite build` → `dist/`: the initial chunk, the lazy chunks above, one CSS
  file, `sw.js`. `size-limit` guards the initial chunk (40.2 kB brotli),
  `sw.js` (2.7 kB) and each lazy chunk or worker over ~2 kB (~5 % above its
  size).
- CI (`.github/workflows/ci.yml`) runs static checks, unit tests with
  coverage, E2E in shards against a `--mode e2e` preview build
  (`E2E_PREVIEW=1`) plus the PWA tests, and build + size + Lighthouse, which
  uploads `dist/` as an artifact. CodeQL and dependency review run on pull
  requests.
- `deploy.yml` publishes that tested artifact to GitHub Pages after CI passes
  on `main`, without rebuilding.
- `deploy-workers.yml` type-checks and tests the Workers once (`checks` job),
  then deploys them when
  `workers/**` changes on `main` (the deploy jobs wait for it and install only
  the runtime dependencies, without optional peers such as typescript, plus a
  global wrangler that wrangler-action picks up; the history Worker also
  applies its D1 migrations; the sync Worker's Durable Object classes are
  created by its `[[migrations]]` on deploy, and it also deploys when
  `src/contracts/**`, which it bundles, changes); `history-snapshot.yml` runs the hourly snapshot job (GitHub's
  schedule, backed by the history Worker's Cron, ADR-029). Both are
  skipped without the Cloudflare secrets (README, Operations).
