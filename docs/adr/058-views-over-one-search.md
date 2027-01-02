# ADR-058: Views Over One Search

## Status
**Implemented** - 2026-12

**Amended 2027-01:** Escape never leaves a view; it only closes modals
(and menus, the context menu, fullscreen). Back and the tabs leave a view.
The Route view used to leave on Escape while the Map view did not, and
the scenarios contradicted each other and this record. A route stop, a
flip, a plan's shop and an item's places now open the in-page Map view,
not a modal map (since 2026-12-29).

## Context

The site began as one trade table under a search: Buying, Paying, pills.
Three ways to look at the same market were added beside it, each its own way:

- the **results map** (ADR-043): a modal dialog from a header button, showing
  the shops of the current search;
- the **Map Art page** (ADR-049 section 10): a full-screen overlay at
  `#map-art`, from its own header button, with its own bar (✕, title,
  filter "All / For sale", order, size, cart) and every picture players saw,
  whatever the search;
- the **Collectables page** (ADR-057): another full-screen overlay at
  `#collectables`, from another header button, with its own bar (✕, title,
  its own search field, order, kind chips) and a centred column.

Each covered the search, so the search had nothing to do with what they
showed: a player searching "signpost" got every picture; one searching
"berserk" had to type it again in the Collectables page's own field, whose
"N trades →" then replaced the search. The header's market group mixed
buttons that open dialogs (rates, flips) with buttons that replace the page,
and each new collection (banners next) would add another button and
another bar.

## Decision

### 1. Tabs under the search, one search for all

The search card gets a last row of tabs: **Trades · Art · Collectables ·
Map** (and **Route** while navigating, §7: the trades and the galleries
first, then the maps; the Map Art view's tab is "Art", short and apart
from "Map"; `index.html`, `app/views-setup.ts`). The search fields, the
pills, the field menus and the header's tools stay; a tab only changes how
the search's results show, in place of the trade table. The results map,
Map Art and Collectables header buttons are gone; the header keeps the tools
that act on the market and give you back (help, rates, flips, sync,
watchlist, cart), all dialogs.

A view is **never wider than the trade table** (1200 px) and scrolls with the
page under the sticky search. The Map view's map is a rectangle as wide as
the trade table and down to the window's foot, like the other views (its
players off the map sit just inside its edge, towards them); it was round
at first, which left the corners empty and the map smaller than the panel.
Nothing that scrolls shows above the search or in its rounded corners: the
page's background covers the window from its top to the card's foot (the
card's `::before`, the card itself its `::after`). A tab's count has room for
four digits whether it shows or not, so the tabs never move as counts come
and go.

### 2. What each view shows of the search

Every view reads the search's results (`app.renderer.getResults()`): the text,
lenses, biomes, shop filter, quick filters, Nearby and hidden shops all apply
without each view knowing them.

- **Trades**: the table, as before.
- **Map**: the results map (ADR-043), the same dialog opened with `show()` in
  the page instead of as a modal (`map/shop-map-dialog.ts`
  `showResultsView`). It draws again half a second after the typing stops
  (`VIEW_TIMING.MAP_REFRESH_MS`), so tiles aren't fetched at every key, and
  only when the search shows other shops, other texts or another Nearby
  circle (`shopSetKey`): a search in the background (the shop data's
  refresh, the price trends) leaves the map, and where the player moved it,
  as it is. (Amended by ADR-061: what changes is drawn in place, on the
  same map; it is fitted again only when the player's search finds other
  shops, `views/map-draw.ts`.) A **trade row's click** (or Enter on it) opens the Map view on
  that row's shop, selected among the results (`Views.show('map', shop)`;
  ADR-043 §6), instead of a modal map over the table. A
  modal map (a route stop from the cart, a place from a collectable) takes its
  place while open and gives it back when closed. "Show trades" of a shop goes
  to the Trades view.
- **Map Art** and **Collectables**: galleries of items that exist whether a
  shop trades them or not (a museum). **The search filters them as it filters
  the trades, pills and all; nothing in their bar overrides it**
  (`views/gallery-filter.ts` `createShownCheck`). Their filter answers
  where the items are: in the search's shops, placed in the world, or
  anywhere (In shops | Placed | All):
  - **In shops**: the items the search's trades sell; for collectables also
    those they take, when the search names nothing to buy or names the item.
  - **Placed** (amended 2026-12): those of All that players' game mods saw
    placed in the world: a collectable in an item frame or display, a
    picture in an item frame (`GalleryEntry.placed`). Where they are is
    the Map view's to show, through its layers (§2a below): the gallery's
    filter is its own and leaves the map as it is.
  - **All** (the default; "Also unsold" until 2026-12): those, and every other item players saw
    that the search's *item* parts name: the Buying text (a picture's name; a
    collectable's name, lore and type, `-word` honoured), the Buying category
    and biome (tested on the item itself and as the shops list it: "Claim
    Blocks" finds only claim blocks, and no picture), and none of the
    categories left out. With an empty search: all of them.

  The search's *shop* parts (Paying, a shop or owner, Nearby, a price
  change, a filter on the trades) only a shop can answer: while one is on,
  All is disabled, its tooltip says which part (`unsoldBlocker`), the view
  shows In shops, and Placed only what those shops sell. Each option shows
  its count, as the tabs do, so the bar needs no count of its own.

  Three groups rather than "In shops / Also unsold / Seen": a "Seen" next to
  "Also unsold" would have been a part of it, and the shops' items are seen
  too, so the three overlapped like three worlds. They answer one question
  now, where to find it. "Placed", not "Seen": the mods see what shops sell
  as well. On Art every picture players sent hangs in a frame, so Placed
  lists what All does.

  First the filter was "All seen / In shops", All seen matching only the
  Buying *text*: with "buying Claim Blocks" the Trades tab showed 18 trades
  and Collectables all 173 items, Art all 1,247 pictures. The page had two
  filters that disagreed; Collectables had a third, its kind chips, a
  second list of categories ("Claim blocks" there and "Claim Blocks" in
  the Buying menu, "Coins & tokens" against Admin and Community Currency).
  So the Collectables list was grouped by the Buying menu's categories
  themselves (the first that has the item, in the menu's order, else
  Other), with no row of its own above it: each group starts under the
  same divider as Art's groups by Similar (a fading hairline with the
  category and its count in a pill, `.view-divider`), and in both views
  the divider sticks under the search while its group scrolls past. One vocabulary: the search filters
  by it, the list groups by it. Grouping by what the menu says also shows
  where the categories are rough (a donor voucher is a book, so it sits in
  Enchanting, as "buying Enchanting" finds it among the trades). The
  category "Collectibles & Rarities" became "Collectables & Rarities", the
  tab's spelling.

  *Revised.* The rough spots were too many: the 26 numbered "GCU Events
  Collectible"s were scattered over Gear, Food, Flowers, Redstone and
  Other by the type each happens to be, Gift Cards and vouchers sat in
  Enchanting as books, and Other held coins nobody recognised. What the
  server's items are for is in their names and lore, which categories (item
  types) never read. So the list has groups of its own again
  (`collectable-groups.ts`: GCU Union, Playtime & AFK, Vouchers & Rewards,
  Community Coins, Server Currency, Claim Blocks, Armor & Wings, Weapons &
  Tools, Spawn Eggs, Rarities, Curiosities, Other; the first that has the
  item wins, and the page lists the groups by name, Other last). This is not the third filter the page once had: the groups
  are only headings (no chips), and the search's category still filters the
  list, as it filters the trades.

  **An item's trades**: both galleries go to the Trades view for them, the
  same way. A collectable's row has a quiet "N trades →"; a photo for sale
  has a faint tag, and the viewer's For sale heading
  the same "N trades →". A picture's search is **the picture itself**: the
  scope's picture filter (`SearchScope.picture`, `?art=<hash>&artname=<name>`,
  a pill "picture Golden Raccoon"), which keeps the trades that give a map or
  bundle showing it, in every shop, whatever the item is called
  (`createSellsCheck` in `map-art/map-art-sales.ts`, through `mapArtMarks.sells`
  once the history updates load the map art index; until then it keeps none,
  and the search runs again when the index is in). The tag counts them over
  every shop but the hidden ones. At first it searched a name, the one most
  of its shops sold it under, and narrowed that to the shop when the name was
  shared (a plain "Purple bundle" finds every purple bundle): a guess, and a
  shop pill the player hadn't asked for. Galleries treat the picture filter
  like the shop filter: only shops can answer it, so All is off. The Trades view is where a trade is
  judged: the Deal %, its shop on the map, the watchlist, the cart. Art's
  photo used to have a cart button that added the first trade in stock: one
  tap, but the player didn't see which shop or price it chose. The
  viewer's For sale rows still add a trade they show, shop and price
  beside it. Going there replaces the search with the item's exact name
  (`QuickSearch.showItemTrades`), but the tab change and the new search are
  **one history entry** (`urlSync.joinTopEntry`): one Back returns to the
  gallery with the search before, Forward to the item's trades. (At first a
  tab entry and a search entry: Back gave the search before, still on
  Trades, and only a second Back the gallery.)

  The search uses **the name the trades know the item by**, not the
  gallery's: the mapping rules give some server items a type of their own
  (a 50 Votes Certificate trades as a Vote diamond, `Collectable.tradeSearch`),
  and a named bundle is found by its seller's name ("Deck of Cards" on a
  Bundle, `exactResultName`); an exact name leaves out double quotes, which
  a query can't hold (`exactName`). A collectable's search is the side
  shops sell it on, else the side they take it on. The count on the link
  is **what that search lists**: only trades with stock (the search lists
  no other), and every trade the search finds by that name, other items
  called the same included (the mapping rules give several protection
  blocks one name; a shop sells two "Tomie" maps), counted over all trades
  but the hidden shops (`countListed`, `indexListedSales`). At first the
  link searched the gallery's name ("50 Votes Certificate": no trade) and
  counted the item's own trades, out of stock too ("83 trades" for 19
  rows).

### 2a. The Map view's layers (amended 2026-12)

A player looking at what hangs in item frames asks where, and the Map tab
is where the page answers where. So the Map view has **layers, each on or
off apart**, chosen in its Layers menu (a button top right, where a modal
map has its ✕; `map/map-layers-view.ts`): **Players**, **Player shops**
and **Admin shops** (the search's shops, the server's apart from the
players', `shopsOfLayers()`; one layer until December 2026, still stored as
`shops`) and one for each gallery
view, **Collectables** and **Art**, with the gallery's choice of where:
**In shops** (each item at the search's shops that sell it, or take it),
**Placed** (where players placed it) or **All** (both). Choosing where
turns its layer on. The layers are remembered on the device
(`stores/map-layers-store.ts`, not synced); at first Players and both shop
layers are on and the galleries off, the map as it always was.

A gallery layer **follows the search as its view does** (`createShownCheck`
with the layer's choice): "buying coin" shows the coins on the map. A view
gives the Map view its layer through its handler (`ViewHandler.mapLayer`:
a noun for the title and `marks(show)`, which loads the view's code and
data as needed and gives `PlacedMark`s: the place, a key, a title and how
to draw it), so another gallery (banners) adds one the same way, and
`Views.mapLayers()` lists those of the enabled views. Where an item goes is
pure (`layerSpots` in `map/map-layers.ts`: once at each shop, then each
place). The Map view loads the layers' items before it draws
(`loadLayerItems` in `app/results-map-view.ts`; only the latest load
draws), and counts them by what they are
in its title and under it ("Elytra: 15 shops, 3 collectables, 2 pictures";
"nothing" with every layer off). A layer whose code or data can't be had
is told (`toastLoadFailure`, "Couldn't load the Art layer") and shows
nothing; the next drawing tries again. A change of the layers shows on the
same map, where it looks (amended by ADR-061: it was drawn again and fitted
to what it shows, which made the map flicker and jump); the menu's **Show
all** fits it to everything it shows.

At first (2026-12) a gallery on Placed put its items on the map, and only
then: the map's content hung on another view's filter, the player couldn't
see the art and the collectables together, nor the shops that sell them,
and "Placed" had to be chosen in a view that wasn't showing.

Each is drawn **as itself**, not as a dot: a collectable as the game draws
it (its textures from the jar, a letter without them), a picture as its
thumbnail (a wall of maps at its shape), on a small framed tile over the
shop dots (`shop-map-markers.ts`). Tiles that would overlap group like the
dots, the first showing with a "+N" (`createShopDotGroups` with a larger
collision distance): Art on All with no search puts some 2,500 pictures on
the map, grouped to a few tens of tiles. **A tile is drawn only once it
shows near the view**: each picture is a request to the history Worker, so
only the tens in sight are fetched (the gallery paints its photos the same
way). The drawing stays in the galleries' lazy chunks: the map positions
what it is given and calls `draw(slot)`.

**Pressing a tile shows the thing where it belongs** (`PlacedMark.open`):
on the Map view a collectable's tile goes to the Collectables view with its
filter on the layer's choice (which shows it) and its item scrolled to the
middle, lit up a moment and its pin focused; a picture's goes to the Art
view, the same filter, with the picture open large in the viewer. Both are
a view change, so Back returns to the map as it was left. The viewer joins
the Art view's entry (ADR-063), so one Back, its ✕ or one Escape from a
picture opened this way returns to the map (Escape used to close only the
viewer and leave the player on the Art view, which they never chose). A tile is not selected like a shop: the player asked what it is,
and the gallery says that better than a pin and coordinates.

The maps a gallery opens itself (a collectable's or photo's pin, the
viewer's places) draw the item the same way, not as a dot
(`openPlaces(places, draw)`; the modal map's history entry holds only the
places, the draw function is kept beside it for Forward). Their single
place is ringed in the pin's colour instead of carrying the pin, which
would cover it, and pressing a tile there closes the map: back to the item
it came from. They have no Layers menu: they show what they were opened for.

### 3. Tab counts

While the search narrows (a field has text or a pill is on), each tab counts
what its view shows by default: Trades its rows, Map its shops
(`countShops`), Map Art its photos with All (a wall of maps is one photo,
as the view shows it), Collectables its items with All. A view's code
gives its counter when its data is in (`Views.setCounter`); until then the
tab shows no count. With an empty search the tabs show no counts: everything
is there. The counts, and the redraw of a view other than the trades, wait
for an idle moment after a search (`requestIdleCallback`, at most
`VIEW_TIMING.IDLE_TIMEOUT_MS`), so they never hold back the results of a
key; a newer search drops a pending one.

### 4. The address and Back

The fragment names the view: none for Trades, `#map`, `#map-art`,
`#collectables` (`parseViewHash`), next to the search's query
(`?buy=signpost#map-art`); the search's URL sync keeps the fragment. A tab
click (or a row's click, to the Map view) is a history entry, typing isn't
(the search's own entries settle as before): Back goes to the view before.
A run of arrow keys along the tabs is one entry too, as typing is
(`tabKeyStep`): the next key takes the run's entry, one back to where the run
started goes Back, and the run ends when the focus leaves the tabs (before,
every key was an entry, and Back went through each tab passed on the way).
The entry remembers that view and the row's shop (`readViewEntry`), so
Forward or a reload opens the Map view on the shop again; without such an entry
(the page opened at `#map`, or a search's entry since) they choose the
trades. Escape never leaves a view (amended 2027-01): Back and the tabs do. A fragment that names no view (a cart link, a pairing
code) is left to its owner, which takes it out first.

**Back undoes exactly the last step** (`features/back.feature` walks the
routes). Each step is one history entry: a view chosen, a row's map, a
shop picked on the map (a "+N" dot too, which also flies in), the shop put
away (a click on the map's ground), a map opened from a dialog, and a
jump to the Trades view with a search: a shop's or a player's "All N
trades" from the map does what a collectable's "N trades →" does, the view
and the search one entry (`QuickSearch.showShopTrades`, `inTradesView`).
First it made two (the filtered search while the map still showed, then the
Trades view), so Back left the shop filter on, over the map. A search made
by a click (a row menu's Buy, a shop's trades) is a step of its own even
right after typing (`urlSync.startStep`): it used to replace the typed
search's entry when it came within a moment of the typing. On Back the
search is restored first (url-sync's listener) and the view shows after
(`views-setup` follows a tick later), so the Map view finds its map, shop
and zoom for the search it was left with, instead of drawing the next
entry's results first and the restored search's after, without its shop.

**The page owns its scroll places** (`app/scroll-memory.ts`,
`history.scrollRestoration = 'manual'`): every history entry gets an id in
its state (stamped where entries are pushed and replaced, so no caller
needs to know; a pushed copy of a state gets a new one), the place is kept
under the id while scrolling, and on Back or Forward the views put it back
once the entry's view shows, again each frame while what loads makes the
page tall enough, until the player scrolls or 1.5 s have passed. The
browser's own restoring ran before the views swapped what shows: it clamped
an entry's place to the other view's height, and the place then recorded
for the view was wrong too, more at every Back and Forward (Art lost its
place after a few back-and-forths). Scenarios go back and forth again and
again from the trades, Art and Collectables and check the place each time.

A view **comes back as it was left** when its tab is chosen: each keeps its scroll position
(`ViewsState.scrolls`, the trades' as before), Back or Forward gives the focus
back to what had it (the clicked "N trades →", without scrolling), and a
gallery keeps its rows, pictures and filter while hidden. Showing again it
draws nothing: once the page is idle it checks whether the search changes
what it would show (`drawnKey`: the rows or photos, their counts, the
filter and order) and only then draws again, from its top. Before, Back to
a gallery showed "Loading…", drew every row and item picture again and
started at the top, so the item the player came from was gone.

The Map view keeps **where its map looked** (its centre in blocks, its
zoom and world: `MapLook`, `readLook` when its map closes) and looks there
again when shown with the same search (another search fits the map to its
shops; since ADR-061 also the shop selected, `readView`, left where it is);
a row's shop out of sight comes into the middle, zoomed in at least
as far as on its own. **A shop picked on it** (a dot clicked, with a "+N"
too: the map then also flies in on the shops behind it) and **the shop put
away** (a click on the map's ground) are history entries (`Views.step`, the
entry's `steps` counting the view's entries, so leaving it goes back past all of
them, `history.go`). Zooming and moving are no entries, but each entry
keeps where its map looks (`Views.note` on every move, `look`), with the
shop selected (`shop`): Back and Forward fly
the map there and select as the entry says
(`ViewHandler.restore`, `map/map-view-entry.ts`).

**Every shop's dot sits on its spot, at one size, and never moves**, so
zooming is smooth. Where dots would overlap at the current zoom, only the
best deal among them shows (the lowest Deal %, the selected shop always),
stacked (a second dot peeking out behind it; a small "+N" until December 2026) for the shops behind it; those fade out, and fade in once
the map is zoomed in far enough to set them apart (`map/shop-map-groups.ts`;
collision hiding, as Mapbox and Google Maps place their symbols). Clicking a
dot with a "+N" **selects its shop and flies in** (animated, 0.6 s) at most two zoom levels, at most
to 16 pixels a block; shops zooming can't set apart (one spot) are listed to
pick from. A "+N" click once flew in only, and the card kept the shop picked
before: on a phone, where most dots carry a "+N", tapping another shop
seemed to do nothing (ADR-043). A placed thing's tile with a "+N" still only
flies in: one is opened once they stand apart. The dots are 12 px, smaller than before (16 px, growing with the
zoom). The fade is on the dot inside each marker: a transition on the marker
itself replaces Leaflet's own transform transition, and the dots then jumped
to their places while the map was still zooming (a step of the results map
scenario checks no rule of ours does). Where the map looks is kept in its
history entry once it has been still for 300 ms (and right before a step),
not at every step of a wheel zoom or drag.

Two layouts came first. A click fanned a group out on a circle (as the
Leaflet and Google Maps "spiderfiers" do, which only work for a handful of
markers): around spawn dozens of dots in overlapping fans, gone again at the
next zoom step. Then, close in, overlapping dots were pushed apart with lines
back to their spots (collision relaxation with crossing removal): tidy, but
the dots packed into a honeycomb over the town and jumped after every zoom,
as the layout was made again for the new zoom.Before that, a group
zoomed in at once, until its shops separated, as deep as the map goes (64
pixels a block, a few blocks across), with a list for those on one spot: the
player lost their bearings, and Back didn't zoom out.

**A map opened as a modal** (a route stop from the cart, a flip's or a
plan's shop, where a picture or a collectable hangs) is a history entry too
(`app/modal-map-history.ts`, `mapEntryState`, holding its places): Back, its ✕, Escape and its
backdrop close it (going Back), and what was under it is there again, the
cart opened again; Forward opens it again. So is the Map Art viewer
(ADR-063, which makes both one mechanism, `app/modal-history.ts`). Any other modal has no entry:
with one open, Back and Forward go through the page beneath it.
Everywhere an item was seen shows on one such map: a collectable's pin
(with the count when there are several) and the Art viewer's "Show all N on
the map" open all its places at once, fitted to them on the world with the
most (`openPlaces`, counted as places, not shops); a picture's row still
opens its one place. Art's photos have the same pin with the count as
Collectables' tiles. On busy ground (map art at spawn) a white place dot
was hard to find, so places are drawn in the selected shop's blue with its
halo and a ring that pulses three times as the map opens; places too far
apart to show at once (a wall at spawn, another at the world border) open
close up on the newest instead of on the whole world.
A view whose code isn't
in yet shows once its tab is enabled; one whose code fails to load is told
(`toastLoadFailure`) and the step that chose it is undone, back to the view
before (the trades in the same entry for an address that named it;
`Views.fallBack`, ADR-063), so the next click tries again.

### 5. Keys and touch

The tabs are a `tablist` with automatic activation: ←/→ move along the
tabs (round), Home and End to the ends, past tabs whose data isn't in yet;
only the chosen tab is in the Tab order (`stepView`). The Map view keeps the
focus where it was (the tab, or the search field being typed in). On a touch
screen the tabs are 44 px tall and scroll sideways if they don't fit.

### 6. One control for the views' bars

The segmented control both galleries use (filter, photo size) moved out of
map-art to `rendering/segmented-view.ts`, its options and keys to
`views/views.ts` (`SegmentOption`, `stepOption`, `SHOW_OPTIONS`), so every
view's bar has the same control with the same words.

On a phone a gallery's bar was the first thing the page scrolled past, and
back at the top only by scrolling all the way up; on Art it took two lines
(filter and Sort, then S M L) over the first group's line. Now an option
may have a short label the phone shows (`SegmentOption.short`: "All", not
"Also unsold"; since Placed, "Shops", not "In shops"), and the bar scrolls away with the rows but comes back,
sticking at the window's top over them, when the page scrolls up a few
pixels; scrolling down tucks it away again, and the group titles stick
under it while it shows. The keyboard reaching it brings it back. Art lost
its Sort menu: its photos are always by colour (ADR-049 §14).

Amended 2026-12: the whole top bar follows the scroll, on every screen and
every view, the trades too. On a phone the search card (fields, pills, tabs)
used to scroll away for good, so changing the search or the view meant
scrolling all the way up; on a desktop it was pinned and took the top of
every view. Now it tucks away as the page goes down and the smallest scroll
up (8 px the same way, `views/top-bar.ts`) brings it back at the window's
top, a gallery's bar under it and its group titles under both. It is sticky
with a `top` that the state sets (`rendering/top-bar-view.ts` sets
`data-top-bar` on the root and the heights): tucked, `top` is minus its
height, so it scrolls away from its own place and waits just above the
window; shown, `top` is `--top-bar-top` (the body's padding on a desktop, 0
on a phone). Sliding `top` (not `transform`) moves it from wherever it is
without a jump. A gallery's bar has its page background from a layer under
it, not a state, and a first group's line standing in it sticks there too;
the heights are measured as they change, and what scrolls under the bars
clears them by its own `scroll-margin-top` (ADR-060). Showing a view shows the bar (its
tabs chose it), the keyboard reaching it does too; an open field menu holds
it (the menu hangs from it), and so does typing on a touch screen (the
keyboard coming up scrolls the page). The Buying field still takes the
focus on load, but on a phone the field in use grows only once a field is
touched, a key pressed or the focus moved (`data-fields-used`), not at once.
The bar's code comes with the search menus' chunk (`app/search-menu-lazy.ts`,
loaded at the start), out of the initial bundle; until it is in, the search
scrolls away with the page.
### 7. The Route view, while navigating

Live navigation was a round modal over whatever view showed: the search
and the trades were out of reach until it was closed, and closing it ended
navigation. It is now the **Route** view (`#route`), the last tab, which
exists only while navigating (`isTransientView`): Start in the cart's Route
tab turns the tab on and shows it (`app/route-view-setup.ts`, enabled from
the maps chunk), End route (or the cart's Stop) turns it off
(`Views.disable`). The map is a rectangle as wide as the trade table and
down to the window's foot, like the Map view, with End route at its top right and no ✕:
a ✕ next to End route read as "stop" but only left the view.

- **Leaving keeps navigating.** Back and another tab only
  leave the view: the position is still followed and stops still tick off
  on arrival (ADR-050), and the Route tab (being there says navigation
  runs) brings the map back, measured again (`invalidateSize`). Closing the
  cart no longer stops navigation either.
- **An address naming the view while it is off** (Forward to `#route`
  after End route, a reload: navigation doesn't survive one) shows the
  trades in the same history entry, instead of waiting for a tab that
  won't come.
- It is the one view that doesn't show the search: it shows the cart's
  route. It is a view anyway because it takes the same place and wants the
  same ways in and out, with the search still at hand.

## Alternatives

- **Keep them as pages over the trades, with a shared frame** (one bar, one
  viewer): consistent, but the search still doesn't reach them, and every
  new collection is another header button.
- **One "Collections" button with tabs inside a page**: fewer header icons,
  same disconnection from the search.
- **Modal dialogs**: they can't keep the search live behind them, and the
  galleries open their own viewer, which would be a modal on a modal.
- **Only a lens (show only what the search's trades have)**: warm, but loses
  the museum: pictures and collectables nobody sells, which players want to
  see too. All keeps them, found by the search's Buying side.

## Consequences

- One search for everything: a search for "signpost" shows the trades, the
  shops on the map, the signpost pictures (sold or not) and no collectables,
  and the tabs say so before they are chosen.
- The header lost three buttons; a new collection (banners) is a tab and a
  view, not a button and a page with its own bar.
- The Map Art and Collectables views no longer cover the page: no inert
  header, no focus juggling, no Esc to leave; a tab or Back leaves.
- The results map is no longer a modal from the header; a row's map, a
  route stop, a flip and a plan's shop open it in the page as the Map view
  (amended 2027-01; they were modals until 2026-12-29).
- Counting a gallery tab at every search costs a gallery build over the
  results (a few milliseconds with the index's lookup and wall layout kept,
  `buildGallery`'s `lookup` and its per-index layout), only while the search
  narrows, in idle time. No request, Worker or storage changes.
