# ADR-043: Nearby Filter, Distance from Me, and the Results Map

## Status
**Implemented** - 2026-12

## Context

The Dist column was the overworld distance from spawn (0, 0). Players don't
shop from spawn: they want what is close to where they stand, and they want
to see where the shops of a search are. The app already knows who "me" is
when live navigation was used (the Route tab's player name,
`STORAGE_KEYS.NAV_PLAYER`) and has a live player feed (ADR-027), but both
lived in the lazy maps chunk.

Constraints:

- The initial bundle was 41.0 of 42 kB (brotli). The feature must load on
  demand (ADR-021), and must not load the maps chunk or Leaflet just to
  measure distances.
- The player stream sends a snapshot whenever any player moves, about once a
  second. Re-running the search (and re-rendering the rows) that often would
  be costly and make the table jump.
- Every stream connection is a Worker request on the Free plan (ADR-027).

## Decision

### 1. Nearby is a scope part, with an origin

`SearchScope.nearby: { radius, origin } | undefined` (`search/nearby.ts`):
only shops within `radius` overworld blocks (Nether ×8, ADR-008) of the
origin, **spawn** or **me**. It is a WHERE between WHO and HOW (ADR-023): it
intersects with any search and scope, sits in the URL (`near=me-1000`,
`near=spawn-250`; a link with `me` measures from whoever opens it), and
Backspace removes it after the trade filters.

While it is on, the **Dist column, the distance sort and the Dist header's
tooltip use the same origin** (`getDistanceOrigin()` in
`app/nearby-setup.ts`). Without it everything measures from spawn as before.
There is no manual "saved point": me is a player, spawn is spawn.

### 2. Me: the live position, else where I was last seen, else spawn

`search/nearby-origin.ts` resolves "me" (pure): the live position while the
player is online; when not (or while the first answer is awaited) where they
were last seen (`STORAGE_KEYS.MY_LAST_POSITION`, kept across visits, only for
the same name); without that spawn. Without a player name, spawn. The state
is visible: the pill reads "within 1k of me", "1k of me (offline)" or "1k of
spawn", and the pill and Dist header tooltips say why ("spawn (0, 0):
TestPlayer is not online").

**The End is never an origin.** No portal maps End coordinates to the
overworld, so a player in the End counts as having no live position: "me"
is where they were last seen in the overworld or the Nether ("1k of me (in
the End)", tooltip "…; TestPlayer is in the End"), else spawn. End positions
are not saved as the last position either. End shops are never inside the
Nearby radius (the origin is in the overworld or the Nether, and the End is
no walk from there), and their Dist stays what it was: the distance from the
End's own 0, 0. The results map draws no Nearby circle in the End.

The name is the one live navigation uses. The Nearby menu can set it too:
text typed in the open Nearby submenu becomes a "Me: <name>" row, which
saves the name for both and fills the Route tab's field (no second name
field).

### 3. Picking it

*Nearby ›* is a row under Filters in the Buying menu, next to *Price change
›*, opening a submenu (the same pattern, keys and touch behaviour): "Within"
250, 500, 1,000, 2,000 or 5,000 blocks, each with its result count for the
current search, then "Measure from" Me (with its state: live, offline, last
seen) and Spawn (0, 0). Picking a radius keeps the origin (me when a name is
known, else spawn); picking an origin keeps the radius (1,000 by default).
The pill opens the submenu again; ✕ removes it. A one-tap toggle was
considered, but the counts per radius are what makes picking one easy.

### 4. On demand, and throttled

- The initial chunk only has the radius check, the URL value, the pill's
  plain words and the hooks (`app/nearby-setup.ts`, about 0.9 kB brotli with
  the rest of the wiring).
- `nearby-runtime` (`app/nearby-runtime.ts`: the position store
  `stores/my-position-store.ts`, the origin words and the submenu
  `quick-search/nearby-menu.ts`) loads when the scope has a Nearby filter
  (also from the URL) or a field menu opens. Until then "me" counts as spawn
  while it is looked for.
- `my-position-tracker` (`map/my-position-tracker.ts`) loads only while Nearby
  measures from a named player, with the `player-feed` chunk: the same shared
  feed the maps use, never the maps chunk or Leaflet. It stops (and the feed
  closes if nothing else uses it) when Nearby goes or measures from spawn; the
  feed already pauses while the page is hidden.
- **Throttle:** the tracker hands on a position at once when the player
  appears, leaves or changes world; otherwise only after moving at least
  `NEARBY.MIN_MOVE_BLOCKS` (16) blocks and at most once per
  `NEARBY.UPDATE_MS` (5 s), the latest position following when the time is up.
  The page then re-runs the search only if the resolved origin really changed.

### 5. The results map

A map line icon in the header, after the help button and before the rates,
watchlist and cart buttons,
opens the **current results on the map**: the shop map dialog's map, tiles,
player markers and session handling (ADR-009, ADR-010, ADR-027), with
different content (`openResults()` in `map/shop-map-dialog.ts`,
`map/results-map.ts`):

- **One dot per shop, not per trade** (`map/result-shops.ts`, pure): the
  results grouped by location in the order they are listed, every shop of
  the results. (Until December 2026 it kept only the first 300 shops in the
  results' order; with the deal sort the shops whose trades have no Deal %,
  such as nearly all the admin shops at spawn, never made it onto the map of
  an open search. The dot groups below keep a map of all ~1,300 shops
  readable.)
- A **title** at the top says what the map shows: the search as its recent
  search pill reads, or "All results", and how many shops, e.g. "Elytra: 15
  shops" or "All results: 998 shops". A selected
  shop's pill takes its place. The label at the bottom counts the viewed
  world's shops, and a legend under it explains the colours. The header
  button is named "Map of these results".
- A dot tells **what the shop is**: white in a dark ring for a player's
  shop, black (`--color-admin-shop`) in a white ring for an admin shop, the
  two told apart on any terrain. (Until December 2026 a dot took the colour
  of its shop's best Deal %, green or orange, else black; players found the
  admin shops, which have no Deal %, the harder to tell, and the Trades
  table already shows every deal, so the map now shows only what a shop is.)
  The results map's dots are bigger (22 px markers) and
  don't shrink below full size when zoomed out.
- **Dots that would overlap** at the current zoom (within 18 px of a better
  one, `map/dot-groups.ts`, pure): only the best deal shows, stacked (a second dot of its kind peeking out behind it; a "+N" count until December 2026, clutter on a busy map) for
  the shops behind it, which appear as the map zooms in
  (`map/shop-map-groups.ts`; no clustering library, ADR-021; amended by ADR-070
  to virtualize dots to the padded viewport so hidden and off-screen shops hold
  no DOM markers). Clicking it
  selects its shop and flies in at most two zoom levels; shops on one spot
  are listed to pick from (ADR-058 §4).
- **A click selects what it is on, a click on the ground selects nothing**:
  every dot click (a "+N" too) shows its shop's card, and a click on the
  map where no marker is puts the card away (a step on the Map view, so Back
  brings it back). A "+N" click used to fly in only, so the card kept the
  shop picked before (often far away), and nothing but Back put it away; on
  a phone, where most dots carry a "+N", tapping other shops seemed to do
  nothing.
- The **shops are the point**: player markers stack beneath the shop dots
  (and the Nearby origin, which sits on the spawn's admin shops) and shrink
  to faint dots, named on hover; the rim markers fade too. Both are a
  neutral grey in a dark ring, so no player reads as a shop of the legend.
  Live navigation keeps its players as they
  were.
- With Nearby on, the **circle** of its radius and its origin (spawn, or me)
  are drawn.
- **One world at a time**, like the navigation map's view world: it opens on
  the origin's world when it has shops, else the world with the most; a
  "Nether (3) ›" button switches (a new session, so only that world's tiles
  load). Nether shops stay at their Nether coordinates, and the circle is
  scaled ÷8 there.
- The view fits the world's shops and the circle (at most zoom
  `RESULTS_MAP.MAX_FIT_ZOOM`), so only the tiles of that view are requested.
  When the shops span more than the map shows at its widest zoom (the
  server's far-off bases, 30,000 blocks out), it opens at that zoom on spawn
  (`openingCenter()`; Nearby's origin while Nearby is on), the far shops
  out of view, not on the empty middle between them. Only when spawn has fewer
  than half as many shops within the map's width as the busiest place (a
  search whose shops are far away) does it open on that place.
- Clicking a dot selects the shop (the pin with its halo) and shows its name,
  owner and "All N trades →" plus its matching trades (the first
  `RESULTS_MAP.MAX_SHOP_TRADES`), each with its Deal % and a + that adds it
  to the cart.

The grouping and the view live in the maps chunk; the initial chunk only
gets the button's listener and `ShopMap.openResults()`.

### 6. A row opens the results map on its shop

The header map hides the players and puts the shops first, which is what a
buyer wants from a row too. So clicking a trade row (or Enter on it) opens
the **same map, on that shop**: since ADR-058 the Map view in the page
(`Views.show('map', shop)`, `ShopMap.showResultsView(shop)`), first a modal
(`ShopMap.open()`). The results map of the current results, with the clicked shop selected (pin and pill,
its matching trades with + as on the results map) and the map centred on it,
zoomed in on its neighbourhood (about three tiles across, as the old shop
map opened) rather than fitted to all results, so only the tiles of that
view load (ADR-010). The title, legend, grouped dots, Nearby circle and
faint players are the results map's.

- **The focused shop belongs to the map**, not to one session: it is in the
  world toggle's cycle and has a dot in every session of its world. Switching to another world shows that world fitted, nothing
  selected; switching back selects the shop again and zooms in on it.
- **The selected shop stands alone**: its dot leaves the groups
  (`createShopDotGroups().setSelected()`), so the pin never sits on a group
  and no group's count includes it. Selecting another shop regroups.
- **A route stop's "show on map" and a flip's shop show that shop alone**
  (`ShopMap.openShop()`): the current search has nothing to do with them, so
  there are no result dots, no Nearby circle and no world toggle; the title
  names the shop ("enchant by Builder", `describeShopTitle()`), the pill
  shows it without matching trades, and the players are faint as on the
  results map.

This replaced the old shop map, which drew every shop with stock as a plain
16 px dot (culled to the view) and the players prominently: its content,
`collectShopLocations()` and `QuickSearch.getShopLocations()` are gone, and
the dialog has one kind of content, so the `map-dialog--results` modifier
class is gone too.

## Consequences

- The initial chunk grew from 40.99 to about 41.8 kB brotli (of 42) for both
  features; the rest is in the `nearby-runtime`, `my-position-tracker` and
  `maps-lazy` chunks.
- Distances from "me" are as fresh as 5 s / 16 blocks, enough for a radius of
  250 blocks or more and far cheaper than following every snapshot.
- A page with Nearby from me open keeps one stream (120 requests an hour)
  while visible, like an open map (ADR-027).
- `getOverworldDistanceFromOrigin()` is gone: distances come from
  `distanceFrom(origin, location)`.
- A row's map no longer shows the shops outside the results; "All N trades
  →" or clearing the search shows them. A route stop's or flip's map shows
  no other shop. The initial chunk lost the shop
  location collection (section 6).
