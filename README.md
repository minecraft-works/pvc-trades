# Minecraft Shop Trade Viewer

A web application for viewing and analyzing Minecraft shop trades with exchange rate matrix, deviation tracking, and live map integration for navigation.

## Features

- **Trade Search**: Filter trades by what you want to buy or sell
- **Exchange Rate Matrix**: View currency conversion rates across all tradeable items
- **Market Deviation**: See how each trade compares to other shops selling the same item, in the same currency when possible
- **Shopping Cart**: Build a shopping list and see aggregated costs
- **Route Optimization**: Compute optimal visiting order using nearest-neighbor + 2-opt
- **Live Navigation**: Track your position on the server map and navigate to shops, in a Route tab under the search while you navigate: look at the trades meanwhile and come back, End route stops
- **Price Intelligence**: Automatic clustering of nearby shops and of one owner's shops to prevent price manipulation
- **Fast Probing**: Item-name autocomplete and searches kept in the URL (bookmarkable, Back/Forward between probes)
- **Categories, Shops and Filters**: Click the Buying field (or press `Alt+↓`) for its menu:
  - **Categories** (*lenses* in the docs) narrow a side to a theme, one per field. Picking one keeps the menu open, so you can tick a filter too. There are 14: Map Art, Flowers, Food, Redstone, Gear, Enchanting, Potions, Admin Currency, Community Currency, Claim Blocks, Ores & Minerals, Music & Discs, Collectables, Rarities. "Redstone" on Buying finds hoppers, pistons and observers too; "Map Art" finds single maps and the map art sets sellers sell as named bundles; "Collectables" matches the server's own items (the same set as the Collectables tab) while "Rarities" matches vanilla rarities without them; a shulker box counts by its contents.
  - **Shops & owners** lists every owner and shop.
  - **Filters**: Deals only, Best per item, Shulkers, New (24 h), and **Price change ›**: trades whose price dropped or rose at least 3 % over the last hour, 24 hours or 7 days (pill "Price ▼ 24 h", `?change=drop-24h`); the row arrows then show the change over that period.
  - **Admin shops** (the server's own spawn shops, fixed prices, unlimited stock shown as ∞) are one tap under "Browse by". See [ADR-024](docs/adr/024-admin-shops.md)
  
  Clicking the Paying field shows the same categories ("pay with Food" finds shops that accept food). Typing keeps the menu under the item-name suggestions; each category shows how many results picking it would give for the current search and filters. On phones the menu spans the search card and stays above the keyboard, and the first touch in the menu hides the keyboard so the menu gets the whole screen; a click outside an open menu only closes it. Whatever is active shows as a pill under the fields (✕ removes it) and is kept in the URL (`?lens=redstone&owner=…&filters=best`). See [ADR-023](docs/adr/023-search-lenses-and-scopes.md)
- **Shops and Owners**: The shop's name and owner appear on the map, in the route and in the cart (not in the trade table). Clicking a row opens the Map view on that shop (the Trades tab or Back return to the trades): the other shops of the results are dots, player shops white and admin shops black; hover for a name, click to select one. Pick a shop or player from the Buying menu, or use "All N trades →" on the map, to see only that shop's trades; the filter is kept in the URL (`?owner=…&shop=…`), so a shop can be shared as a link
- **Bargains**: The **Opportunities** dialog (rising-arrow button in the header) opens on the expensive items and currencies that sell far below what the other owners ask: a vote diamond for 3 playtime certificates where the rest ask 8, an elytra for 1 certificate where they ask 2. Each card says what one trade saves, in what you pay and in diamonds, and the usual price it beats; the most saved first. It works for rare items too, where the Deal % is only an estimate. See [ADR-059](docs/adr/059-bargains-and-opportunities.md)
- **Flip Finder**: The **Round trips** tab of the **Opportunities** dialog lists items you can buy at one shop and sell to another player's shop for more, with the profit per trip, and its **Chains** tab longer runs through several shops; "+ Cart" plans the route; turn on the **bell** in its header to get a notification and a sound (a system notification too, if you enable them) when a flip enters or leaves the three best. See [ADR-044](docs/adr/044-flip-alert.md), [ADR-047](docs/adr/047-trade-chains.md)
- **Buy and Sell in Bulk**: Search an item and press the bulk button before the ✕ in the field. In Buying it plans buying: say how many you need, in items, stacks or shulker boxes, and the planner picks the cheapest offers in any currency (compared through the exchange rates, ≈ where a rate is only an estimate), within stock and in whole trades, and says what is short. In Paying it plans selling: say how many you have, and it finds the shops that pay the most for it, within what each can pay, and says what no one buys. When the search finds several items (Elytra with and without Mending), pick one at the top. **Add to cart** sets the cart for the Route tab. See [ADR-041](docs/adr/041-bulk-buy-planner.md)
- **Cheaper Cart**: Add trades to the cart one by one as usual; when the same items cost clearly less elsewhere (5 % and at least one unit of the cart's currency), or a trade in the cart is sold out or its chest is full, the Cart tab says so in one line ("Save 50 % on 1 item"). **Review** shows per item the current and suggested shops and costs with the saving in per cent; **Swap** makes the change (per item, or all at once), with Undo. Only offers paid in currency are suggested. See [ADR-041](docs/adr/041-bulk-buy-planner.md)
- **Price Alerts**: Every watched item alerts when its cheapest offer drops by 5% or more ("Elytra dropped 15% from 13 to 11 Diamond at Sky Shop"), with a sound, and also as a system notification (in front or in the background) if you enable them; turn an item's bell off to silence it. See [ADR-035](docs/adr/035-watchlist-drop-alerts.md)
- **Price History**: The trade details show the item's median price over the last 30 days and how it moved over the last hour, 24 hours and 7 days. Trades whose price moved at least 3 % since the previous hourly snapshot get a small arrow with the change after the item name (▼12% cheaper, ▲4% dearer) that opens the chart. See [ADR-029](docs/adr/029-price-history.md)
- **New Trades**: Trades that appeared in the last 24 hours are marked 🆕 and the "New (24 h)" filter lists them; the same on every device and after a reload, from the hourly history. See [ADR-034](docs/adr/034-new-trades-24h.md)
- **Share a Cart**: The Share button in the cart makes a link; whoever opens it sees the trades (and which prices changed) and chooses whether to import them. See [ADR-031](docs/adr/031-share-links.md)
- **Views over one search**: Tabs under the search show the same results four ways: **Trades** (the table), **Art** (the map art pictures players saw in the game, where they hang and who sells them), **Collectables** and **Map** (their shops on the map, player shops white and admin shops black). The search, its pills and the header's tools stay whichever tab shows, each tab counts what your search has there, and the address keeps the view (`#map-art`, `#collectables`, `#map`), so Back returns to the one before. Art and Collectables follow the whole search, categories and all, and can also show what no shop sells: **All** adds every one your search names (by name, lore and category), **In shops** keeps only what your search's shops trade, and **Placed** what players saw placed in the world (items in item frames, pictures on walls); each shows its count. The **Map** tab's **Layers** button turns players, player shops, admin shops, collectables and map art on or off, each on its own; collectables and map art show what your search has in its shops, placed in the world, or both, each drawn as itself, and a press shows it in its tab. A collectable's "N trades →" shows that item's trades and a picture's tag every trade that sells that picture (a "picture" pill) in the Trades tab, to compare and add to the cart; one Back returns to the view and your search. See [ADR-058](docs/adr/058-views-over-one-search.md)
- **Collectables**: The Collectables tab shows the server's own items the shops trade (certificates, coins, vouchers, named gear sets, mob eggs, claim blocks, Nerchius Poop): items with lore, a glint or levels no player can give them, and the dragon egg. Each tile shows the item large, as the plain game draws it in the inventory (its textures read a few bytes at a time from Mojang's own client jar, blocks as small cubes, the enchantment glint), its name and lore, and nothing else but a quiet "N trades →" that lists its trades. Items players with the game mod saw (in their inventory, chests, trade windows, item frames, or a dragon egg placed in the world) are listed too: one no shop trades says "Seen in the game" (the dragon egg, listed always, "Not seen yet" until someone sees one), and a pin with how many places it was seen at shows them all on one map. One tile each, like a museum's cases (two across on a phone), grouped by what they are for, by name (Armor & Wings, Claim Blocks, Community Coins, Curiosities, GCU Union, Playtime & AFK, Rarities, Server Currency, Spawn Eggs, Vouchers & Rewards, Weapons & Tools…, then Other), the title of the group in view staying at the top. The Buying field finds them by name and lore and its categories narrow them, as they narrow the trades; each group is in name order. See [ADR-057](docs/adr/057-collectables-and-item-textures.md)
- **Sync Devices**: The Sync button (a cloud) keeps your cart, route, collected stops, watchlist, hidden shops and player name the same in every browser you use, live, and in the game with the PVC Trades mod (route in the game, stops ticked off on arrival, Nearby and navigation from your exact position). No account or password: turn it on, then **Add a device** shows a code (and a link) to enter on the other device or as `/pvctrades pair <code>` in the game. Joining replaces what that device held, after asking. See [ADR-045](docs/adr/045-device-sync.md) and the mod's [protocol](docs/sync-protocol.md)
- **Installable and Offline**: Install the site as an app; it opens without a connection with the last shop data it saw, and says how old that data is. See [ADR-026](docs/adr/026-progressive-web-app.md)

### Keyboard Shortcuts

| Key | Where | Action |
|-----|-------|--------|
| `/` or `Ctrl+F` | Anywhere | Jump to the Buying field (a second `Ctrl+F` opens the browser's find) |
| Click or `Alt+↓` | Search field | Open the field's menu (Buying: categories, shops & owners, filters; Paying: categories) |
| `→` / `←` | Field menu | Open Shops & owners / go back |
| `Backspace` | Empty search field | Remove the field's last pill |
| `Tab` | Buying field | Go straight to the Paying field (accepts a highlighted suggestion first) |
| `Esc` | Search field | Clear the field |
| `↓` / `↑` | Search field | Move through the suggestions and menu, or into the results when there is no item name to complete |
| `Enter` | Suggestion list | Accept the highlighted suggestion |
| `↓` / `↑` | Result row | Next / previous trade (`↑` on the top row returns to search) |
| `Enter` | Result row | Open the shop on the map |
| `+` | Result row | Add the trade to the cart |
| `Esc` | Result row | Back to the Buying field |
| `Alt+1` / `Alt+2` / `Alt+3` / `Alt+4` | Anywhere | Toggle "Deals only" (≤ −75%) / "Best per item" / "Shulkers" (only trades with a filled shulker box) / "New (24 h)" (trades that appeared in the last 24 hours) |
| `Ctrl+Shift+X` | Anywhere | Swap the Buying and Paying terms and lenses |
| `←` / `→`, `Home` / `End` | View tabs | Show the previous / next view (Trades, Art, Collectables, Map, and Route while navigating), or the first / last |

Put a name in double quotes (`"emerald"`) for an exact match: it matches Emerald but not Emerald block.

## Tech Stack

- **TypeScript 7** (the native compiler) with strict mode, checked over all code (app, service worker, tests, scripts, tools, Workers)
- **Vite 8** for development and builds, with a hand-written service worker
- **lit-html** for escaped-by-default DOM templates, under a Trusted Types CSP
- **Valibot** for runtime schema validation
- **Leaflet** for maps, loaded on demand
- **Vitest** for unit tests, **Playwright-BDD** and Playwright for browser tests
- **oxlint** (with type-aware rules) and **ESLint 10** (typescript-eslint, SonarJS, Unicorn), stylelint, htmlhint, knip, dependency-cruiser
- **Cloudflare Workers**: CORS proxies for the map server's shop and player data, a price history and new trades API on D1, an anonymous telemetry endpoint, and device sync on Durable Objects

## Getting Started

### Prerequisites

- Node.js 24 (`.nvmrc`)
- npm 11

### Installation

```bash
npm install
```

### Development

```bash
npm run dev          # Dev server at http://localhost:5173/pvc-trades/
npm run dev:sync     # Same, with a local sync server: open it in two browser profiles to try Sync
npm run fetch-data   # Download live shop data to public/data.json (used on localhost)
npm test             # Unit tests
npm run check:fast   # Quick gate: typecheck, unit tests, oxlint, CSS/HTML lint
npm run check        # Full gate: typecheck, all linters, knip, dependency rules, coverage
npm run test:e2e     # BDD and Playwright spec tests (PORT=5199 for a separate dev server)
```

Git hooks run automatically: pre-commit lints and fixes the staged files and runs the
related unit tests; pre-push runs `npm run check:fast`. CI runs `npm run check` and the
E2E tests. See [AGENTS.md](AGENTS.md) for every command.

## Project Structure

```text
├── src/               # App: main.ts wires feature folders (app, search, rendering, map, navigation, pwa, telemetry, …)
├── styles.css         # Entry stylesheet: cascade layers, imports styles/*.css
├── public/            # Static files copied as-is: config and data JSON, icons, manifest, favicon
├── features/          # Gherkin scenarios and step definitions
├── tests/             # Playwright specs and shared test helpers
├── workers/           # Cloudflare Workers: shops, players, history, telemetry, sync
├── scripts/           # fetch-data, history snapshot job, telemetry and usage reports, contract generation, build plugin, checks
├── tools/             # Offline tools (chat log parser)
├── docs/              # Architecture, glossary, ADRs, the game mod's contract (sync protocol, shop deals, map art, generated contracts/)
├── index.html
└── AGENTS.md          # Conventions and workflow (for AI agents and humans)
```

## Configuration

The JSON files in `public/` are served next to the app and validated on load.

### `public/config.json`

```json
{
  "dataUrl": "https://pvc-shops.minecraft-works.workers.dev/",
  "historyUrl": "https://pvc-history.minecraft-works.workers.dev/",
  "telemetryUrl": "https://pvc-telemetry.minecraft-works.workers.dev/",
  "syncUrl": "https://pvc-sync.minecraft-works.workers.dev/",
  "dataRefreshMs": 60000,
  "squaremap": {
    "baseUrl": "https://web.peacefulvanilla.club/maps",
    "playerRefreshMs": 1000
  },
  "analysis": {
    "shopClusterDistance": 16,
    "maxTransitiveIterations": 10,
    "minIndependentShops": 3,
    "minIndependentShopsPerItem": 2
  }
}
```

`historyUrl`, `telemetryUrl` and `syncUrl` are optional: without them price history is
hidden, no reports are sent and there is no Sync button. The players Worker URL is set at build time (`VITE_PLAYERS_URL`,
default in `src/map/players.ts`). When a host changes, update the Content-Security-Policy
in `index.html` too (`src/csp.test.ts` checks it).

### `public/core_currencies.json`

The currencies used for exchange rates:

```json
["Netherite Ingot", "Diamond Block", "Diamond", "Emerald Block", "Gold Block", "Iron Block"]
```

### `public/block_conversions.json`

Blocks and the base item they are made of; `"reversible": false` keeps a block that
cannot be crafted back (quartz) a separate item:

```json
{
  "diamond block": { "base": "diamond", "multiplier": 9 },
  "gold block": { "base": "gold ingot", "multiplier": 9 }
}
```

### `public/trade_conversions.json`

Renames custom server items (matched on item type, exact name and enchantment levels),
e.g. a book named "Playtime Certificate" becomes `PLAYTIME_CERTIFICATE`.

## Testing

```bash
npm test                 # Unit tests
npm run test:coverage    # With coverage thresholds (vitest.config.js)
npm run test:e2e         # BDD scenarios and Playwright specs against the dev server
E2E_PREVIEW=1 npm run test:e2e   # The same against a production-like build (as CI does)
npm run test:e2e:pwa     # Service worker tests against a build
```

## Privacy

On some visits the site sends one anonymous report to its maintainer: page load timings
(Core Web Vitals), touch or not, connection type, app version and JavaScript errors. It
never contains what you search for, your cart or watchlist, shop, item or player names,
the page address, cookies or any identifier, and your IP address is not stored. Do Not
Track and Global Privacy Control turn it off, and so does the Privacy link at the bottom
of the page. The code is in `src/telemetry/` and `workers/telemetry/`
([ADR-028](docs/adr/028-real-user-monitoring.md)).

Everything else (cart, watchlist, alerts, navigation progress) stays in your browser's
local storage. Shared cart links carry the cart in the part of the address after `#`,
which browsers never send to a server.

With **Sync** on, the sync server keeps your cart, route, collected stops, watchlist,
hidden shops and player name, and the names of your devices ("Firefox on Android"), so
your other devices and the game mod can show them. Nothing else: no email, password,
Minecraft login or IP address. Each device holds a token that only works for your synced
data; the server keeps only a hash of it. Removing a device ends its token; **Delete
synced data** removes everything at once, and data nobody used for a year is deleted
by itself ([ADR-045](docs/adr/045-device-sync.md)).

## Operations

The site deploys itself: after CI passes on `main`, `deploy.yml` publishes the build CI
tested to GitHub Pages. The Workers and the price history need a one-time setup; until
then their workflows are skipped (not failed), and the app degrades gracefully: price
history stays hidden and telemetry reports are dropped while those Workers answer 404.

1. **Create the D1 database:** `npx wrangler d1 create pvc-history` and note its id.
2. **Set the repository secrets and variables** (Settings → Secrets and variables → Actions):

   | Name | Kind | Value |
   |------|------|-------|
   | `CLOUDFLARE_API_TOKEN` | secret | API token with *Workers Scripts: Edit* and *D1: Edit*, plus what the telemetry Worker's Analytics Engine binding needs (e.g. *Account Settings: Read*) |
   | `CLOUDFLARE_ACCOUNT_ID` | secret | Cloudflare account id |
   | `HISTORY_D1_TOKEN` | secret | API token with *D1: Edit* only, for the hourly snapshot job |
   | `HISTORY_DATABASE_ID` | variable | The id from step 1 |
   | `CF_ANALYTICS_TOKEN` | secret | API token with *Account Analytics: Read* only, for the daily usage report (also `npm run telemetry:report`) |
   | `MOD_REPO_TOKEN` | secret | Fine-grained personal access token for `minecraft-works/pvc-trades-mod` only, with *Contents: Read and write* and *Pull requests: Read and write*: the *Contract to the mod* workflow opens the mod's contract pull request with it ([ADR-056](docs/adr/056-faster-ci-and-contract-pull-requests.md)); without it the workflow only leaves a notice |

   For `npm run telemetry:report`, set `CLOUDFLARE_ACCOUNT_ID` and `CF_ANALYTICS_TOKEN`
   (a token with *Account Analytics: Read*) in your shell; the Usage Report workflow
   uses the same two secrets.
3. **Prepare the telemetry Worker:** enable Workers Analytics Engine on the account (the
   `pvc_rum` dataset is created on first write). The rate limit binding's `namespace_id`
   (`1001` in `workers/telemetry/wrangler.toml`, `1002` for its dev environment) must be
   unique in the account; change it if another Worker uses it.
4. **Deploy the Workers once by hand:** run the *Deploy Workers* workflow
   (workflow_dispatch). It applies the D1 migrations before deploying, which must happen
   before the hourly *History Snapshot* workflow can write (until then it ends with a
   notice saying so instead of failing); later deploys run when
   `workers/**` changes on `main` and apply new migrations first. The history Worker
   serves `GET /history`, `/trends` and `/new-trades`; the last needs migration
   `0003_trade_seen.sql` (ADR-034): until it is applied the snapshot job records only
   the prices (with a notice), and its first run after that records every trade as a
   baseline, so trades show as new from the second hourly run on.
5. **Check the workers.dev subdomain:** the URLs assume the account's subdomain is
   `minecraft-works` (`*.minecraft-works.workers.dev`). It is hard-coded in the CSP in
   `index.html`, in `public/config.json` (and `src/map/players.ts`) and in the test
   mocks (`tests/helpers/endpoints.ts`); on another account, update all of them. The
   history and telemetry Workers only accept the origins in their `ALLOWED_ORIGINS`
   (`wrangler.toml`): the Pages site, and for the history Worker localhost too. The
   telemetry Worker accepts localhost only in its dev environment
   (`npx wrangler dev --env dev` in `workers/telemetry`), so Lighthouse CI and local
   previews don't count as real users. The sync Worker accepts the Pages site and
   localhost from browsers, and requests without an origin (the game mod); its Durable
   Object classes are created by the deploy (`[[migrations]]` in its `wrangler.toml`), and
   its rate limit `namespace_id`s (`1003`, and `1004` for map art pictures) must be unique
   in the account too. It writes the map art pictures players add from the game into the
   history database (ADR-049): the deploy binds it with `HISTORY_DATABASE_ID`, and without
   that variable `POST /map-art` answers 503.
6. **Keep scheduled workflows running:** GitHub's schedules are best effort (runs can be
   skipped for hours) and GitHub disables scheduled workflows in a public repository after
   60 days without activity, which stops the history snapshots (and the weekly CodeQL and
   mutation runs). For the history snapshots the history Worker is the reliable trigger:
   create a fine-grained personal access token for this repository with
   *Actions: Read and write*, and store it as a Worker secret with
   `cd workers/history && npx wrangler secret put GITHUB_DISPATCH_TOKEN`. Its hourly Cron
   (:40) then starts the *History Snapshot* workflow whenever the current hour has no
   snapshot yet and no run is on its way, turning the workflow on again first when GitHub
   disabled it (ADR-029). Otherwise, and for the other workflows, re-enable them on the
   Actions tab (select the workflow, *Enable workflow*); any commit resets the 60 days.
   The token expires (the current one around December 2027): renew it before then, or
   only GitHub's unreliable schedule remains.
7. **Enable the dependency graph** (Settings → Security / Code security): the
   *Dependency review* workflow fails without it.

## Documentation

- [AGENTS.md](AGENTS.md): conventions, commands and workflow
- [Architecture Overview](docs/architecture.md)
- [Domain Glossary](docs/glossary.md)

### Architecture Decision Records

- [ADR-001: Price Aggregation Design](docs/adr/001-price-aggregation-design.md)
- [ADR-002: BDD Test Framework](docs/adr/002-bdd-test-framework.md)
- [ADR-003: Disable Animations in Tests](docs/adr/003-disable-animations-in-tests.md)
- [ADR-004: Route Optimization Algorithm](docs/adr/004-route-optimization-algorithm.md)
- [ADR-005: Class-Based Stores](docs/adr/005-class-based-stores.md)
- [ADR-006: Zod Runtime Validation](docs/adr/006-zod-runtime-validation.md) (superseded by ADR-039)
- [ADR-007: Virtual Scrolling](docs/adr/007-virtual-scrolling.md)
- [ADR-008: Nether Coordinate System](docs/adr/008-nether-coordinate-system.md)
- [ADR-009: Map Tiles Loaded Directly From the Map Server](docs/adr/009-tile-caching-strategy.md)
- [ADR-010: Limiting Requests to the External Map Server](docs/adr/010-tile-loading-minimization.md)
- [ADR-011: Player Position Interpolation](docs/adr/011-player-position-interpolation.md)
- [ADR-018: Trade Deviation Model](docs/adr/018-trade-deviation-model.md)
- [ADR-019: One Exchange-Rate Model](docs/adr/019-exchange-rate-model.md)
- [ADR-021: Lean Runtime Dependencies](docs/adr/021-lean-runtime-dependencies.md)
- [ADR-022: Fast Feedback Loop for AI Agents](docs/adr/022-agent-feedback-loop.md)
- [ADR-023: Lenses, Shops and Filters in the Search Field Menus](docs/adr/023-search-lenses-and-scopes.md)
- [ADR-024: Admin Shops](docs/adr/024-admin-shops.md)
- [ADR-025: Tiered Feedback Tooling](docs/adr/025-tiered-feedback-tooling.md)
- [ADR-026: Progressive Web App](docs/adr/026-progressive-web-app.md)
- [ADR-027: Player Positions over Server-Sent Events](docs/adr/027-player-positions-stream.md)
- [ADR-028: Real-User Monitoring](docs/adr/028-real-user-monitoring.md)
- [ADR-029: Price History](docs/adr/029-price-history.md)
- [ADR-030: Watchlist Price Alerts](docs/adr/030-watchlist-alerts.md) (partly superseded by ADR-035)
- [ADR-031: Share Links for Carts](docs/adr/031-share-links.md)
- [ADR-032: Shop Data Processing in a Web Worker](docs/adr/032-shop-data-worker.md)
- [ADR-033: Cascade Layers and Trusted Types](docs/adr/033-cascade-layers-and-trusted-types.md)
- [ADR-034: New Trades in the Last 24 Hours](docs/adr/034-new-trades-24h.md)
- [ADR-035: Watchlist Price Drop Alerts](docs/adr/035-watchlist-drop-alerts.md)
- [ADR-036: Shared Dialog Shell and Patterns](docs/adr/036-dialog-shell.md)
- [ADR-037: Price Index Across Currencies](docs/adr/037-price-index.md)
- [ADR-038: Shops with a Full Chest](docs/adr/038-full-chests.md)
- [ADR-039: Valibot for Runtime Validation](docs/adr/039-valibot-runtime-validation.md)
- [ADR-040: Workers Edge Caching, Compatibility Date and Logs](docs/adr/040-workers-edge-cache-and-logs.md)
- [ADR-041: Bulk Buy Planner and Cheaper Cart](docs/adr/041-bulk-buy-planner.md)
- [ADR-042: Exclusions and Hidden Shops](docs/adr/042-exclusions-and-hidden-shops.md)
- [ADR-043: Nearby Filter, Distance from Me, and the Results Map](docs/adr/043-nearby-and-results-map.md)
- [ADR-044: Flip Alert](docs/adr/044-flip-alert.md)
- [ADR-045: Device Sync](docs/adr/045-device-sync.md)
- [ADR-045: Identical Trades in One Shop](docs/adr/045-identical-trades.md)
- [ADR-046: Shop Deals for the Game Mod](docs/adr/046-shop-deals-for-the-mod.md)
- [ADR-047: Trade Chains](docs/adr/047-trade-chains.md)
- [ADR-048: Server Shops Reported from the Game](docs/adr/048-reported-shops.md)
- [ADR-049: Map Art Pictures from the Game](docs/adr/049-map-art-pictures.md)
- [ADR-050: Route Modes, Dynamic and Static](docs/adr/050-route-modes.md)
- [ADR-051: Contracts as Code](docs/adr/051-contracts.md)
- [ADR-052: Ratchets for Dependency Rules and File Sizes](docs/adr/052-ratchets.md)
- [ADR-053: Test Speed and the Coverage Convention](docs/adr/053-test-speed-and-coverage-convention.md)
- [ADR-054: Usage Monitoring against the Free Plan](docs/adr/054-usage-monitoring.md)
- [ADR-055: Shared Worker HTTP Plumbing, and the Map Art Index Built on Write](docs/adr/055-shared-worker-http-and-map-art-index.md)
- [ADR-056: Faster CI and the Contract's Pull Request to the Mod](docs/adr/056-faster-ci-and-contract-pull-requests.md)
- [ADR-057: Collectables, and Item Textures Read from the Game's Jar](docs/adr/057-collectables-and-item-textures.md)
- [ADR-058: Views Over One Search](docs/adr/058-views-over-one-search.md)
- [ADR-059: Bargains and the Opportunities Dialog](docs/adr/059-bargains-and-opportunities.md)
- [ADR-060: Sticky Bars: Measured, Layered, Cleared by the Content](docs/adr/060-sticky-bars-measured-layered-cleared.md)
- [ADR-061: The Map View's Map Stays; What It Shows Changes in Place](docs/adr/061-map-view-in-place.md)
- [ADR-062: Touch Floors, Sized by the Pointer](docs/adr/062-touch-floors.md)
- [ADR-063: Modals That Are Steps, and the Focus Given Back](docs/adr/063-modals-that-are-steps.md)
- [ADR-064: A Gallery Draws Again in Place](docs/adr/064-gallery-redraws-in-place.md)
- [ADR-065: Who Moves the Navigation Map, and When It Draws](docs/adr/065-navigation-map-camera.md)
- [ADR-066: UI State Through Redraws](docs/adr/066-ui-state-through-redraws.md)
- [ADR-067: State Kept for What It Is About, and Loads That Recover](docs/adr/067-state-for-its-owner-and-loads-that-recover.md)
- [ADR-068: The Device List Pushed, and Pairing Codes That End](docs/adr/068-device-list-pushed.md)
- [ADR-069: Stock-Weighted & History-Smoothed Reasonable Market Prices](docs/adr/069-reasonable-market-prices.md)
- [ADR-070: Map Pan and Zoom Performance with All Layers Active](docs/adr/070-map-pan-zoom-performance.md)
- [ADR-071: Scenarios That Check What They Say](docs/adr/071-scenarios-that-check-what-they-say.md)

## Troubleshooting

| Issue | Likely Cause | Fix |
|-------|--------------|-----|
| Map tiles blank | Map server unreachable, or it now rejects tile requests (it returns 403 for tiles requested with a foreign `Referer`) | Check the Network tab for tile requests; see [ADR-009](docs/adr/009-tile-caching-strategy.md) |
| Player not found | Name mismatch with the server's player list | Check exact spelling, case-sensitive |
| Cart not saving | localStorage blocked | Check browser privacy settings |
| "Offline · shop data from …" | The shop data could not be refreshed; the app shows its stored copy | Check the connection; it refreshes on its own when back online |
| Search returns nothing | Regex syntax error | Escape special chars or use wildcards |

## Contributing

1. Create a feature branch from `develop`
2. Follow [Conventional Commits](https://conventionalcommits.org)
3. Ensure `npm run check` passes (the pre-push hook runs the quicker `check:fast`), plus `npm run test:e2e` for UI changes
4. Open a PR with description

See [AGENTS.md](AGENTS.md) for conventions.

## License

MIT
