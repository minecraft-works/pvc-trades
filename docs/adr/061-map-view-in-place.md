# ADR-061: The Map View's Map Stays; What It Shows Changes in Place

## Status
**Implemented** - 2026-12. Amends ADR-058 (§2 the Map view, §2a its layers)
and ADR-043 (the results map's sessions).

## Context

The Map view's map was rebuilt whenever anything it showed changed. Each
change went through `showResultsView` → a new map session: the Leaflet map
removed (`removeMap`), a new one made, every tile fetched again (from the
browser cache at best), every dot, player and placed picture drawn again.
Players saw it as flicker, and worse, as a map that would not stay put:

- **A layer turned on or off** (Players, Shops, Art, Collectables, In shops /
  Placed / All) rebuilt the map; any change but Players also fitted it to
  everything again, losing where the player had zoomed in.
- **The shop data's refresh** (every 60 s) rebuilt and refitted the map
  whenever the results' shops changed: a shop sold out, a new one opened.
- **A search that found the same shops** ("elytr" → "elytra") rebuilt and
  refitted it, because its texts were part of what the map "drew for".
- **Showing the view again** (another tab, a modal map closed) kept the
  zoom but dropped the shop selected.
- The key the Map view compared was `JSON.stringify` of the search's scope,
  whose keys the store rebuilt in another order: a background search could
  look like a new one.

Two things were wrong at the root: **who owns the map** (a session was the
unit of everything, so content could only change by replacing the map) and
**when to look anew** (a key mixing what the player asked for with what the
data happened to return, compared by text that wasn't canonical).

## Decision

### 1. A session owns the map; its content is replaceable

A map session (`map/shop-map-session-view.ts`) keeps its Leaflet map, its
centre tile and its tiles for as long as it shows one world.
`MapSession.show(content)` swaps what goes on it:

- the markers (shop dots, placed things, the pin): `ShopMapMarkers.remove()`
  takes off their layers, the popup of a group they list, and every map
  listener they added; new markers are made on the session's own centre tile;
- the Nearby circle (`SessionContent.overlay`, `addNearbyCircle` returns its
  layer); the view setters (`fitResults`, `focusResultShop`,
  `restoreMapLook`) only set the view;
- the players only when their layer is turned on or off (they keep moving,
  and a player selected stays so). The players have their own abort signal,
  so turning them on again never listens twice.

A placed thing's drawing (an item's icon, a picture's thumbnail, fetched
and painted) moves onto the new marker by its `PlacedMark.key`
(`ShopMapMarkers.drawn()`, the markers' `drawn` option), so pictures are
never fetched or painted again for a toggle or a refresh.

The dialog (`map/shop-map-dialog.ts`) shows the Map view's content in place
whenever its map is open in the page on the same world (`liveSession`,
`showInSession`); a new session only starts for another world, a modal map,
or the view shown again after another. The map then only moves when told:
fitted to other results, or to a history entry's look.

### 2. The map fits only when the player asks for other shops

`views/map-draw.ts` (pure) decides, from what the map drew for and the
search now (`MapSearch`: the query as the player set it, `canonicalJson`
of the fields and the scope, the shops found, `shopSetKey`, and `around`:
what the map draws from the search that the player did not ask for anew,
where Nearby measures from):

| Query (the player's) | Shops found | The map |
|---|---|---|
| same | same | nothing (`none`), unless `around` changed: `keep` |
| other | other | fitted to them (`fit`) |
| other | same | drawn where it looks (`keep`): titles and layer items change |
| same | other | drawn where it looks (`keep`): the shop data's refresh, or "me" walked out of or into Nearby's reach |

The first drawing fits. A row's shop out of sight still comes into the
middle (it was asked for). With Nearby around "me" the scope says only
"me": the player walking is no search of theirs, so `around` (the origin,
`getDistanceOrigin()`) moves the circle with them where the map looks and
never fits it, whether or not the shops in reach changed.

### 3. The Map view comes back as it was left

What the view shows is a `MapViewEntry` (`look` and the `shop` selected):
the dialog keeps the last one of the Map view's map (`readView`, updated
whenever its map is read, never by a modal map), and notes it in the
view's history entry on every move (`note`). Shown again, the map looks
where it looked with its shop selected, wherever that shop is
(`ResultsViewRequest.keep`; only a row's `shop` is brought into sight).

**Where it looks is read when it is drawn, not when asked.** The Map view's
map is drawn once its gallery layers' items are in (`loadLayers`, a fetch
and textures for Collectables and Art). A look read before that wait was
put back after it: a player who zoomed in while a layer loaded saw the map
jump back, and left the view with that old look. So a request says only
*keep* (`ResultsViewRequest.keep`), and the Layers menu's redraw asks the
same way: `showInPage()` takes a function that reads the look and the shop
selected (`readView`) once the layers are in. Anything new that redraws the
Map view after a wait goes through it.

### 4. Layers never move the map; Show all does

The Layers menu's last row, **Show all**, fits the map to everything it
shows (`fitResults` on the session's map) and closes the menu. Turning a
layer on whose items are out of sight leaves the map where it is: the title
counts them, Show all brings them in.

### 5. Markers are no tab stops

The map's markers are pressed, not tabbed to (the shop dots always were):
the pin (invisible with nothing selected) and the players get
`keyboard: false`. The keyboard path to a shop is its row (Enter opens the
Map view on it); Tab goes from the map to the Layers button.

## Consequences

- Toggling a layer, a refresh or a search with the same shops costs no tile
  request and no picture fetch; the map does not blink or move.
- A gallery layer turned on can have its items out of sight; Show all and
  the counts in the title tell the player.
- `MapSession.markers` and `.players` are now the current ones (getters):
  code must not keep them across a `show`.
- Tests: `features/map-layers.feature` (the same map and tiles after
  toggles, the drawn item moved, Show all, Tab past the markers, a move
  made while a layer loads kept), `features/views.feature` (a refresh keeps
  the map, its look and its shop; a search with other shops fits; the view
  comes back as left), `features/game-mod-position.feature` (Nearby's
  circle follows "me", the map where it looks), `src/views/map-draw.test.ts`.
  The steps measure where the map looks as the player sees it (zoom, and
  where its tiles are on the screen), not by Leaflet's coordinates, which
  each new map counts from its own centre tile.

## Alternatives considered

- **Keep rebuilding, restore the look after**: still fetches every tile and
  picture again, and flickers; the look was already restored for Players.
- **Diff the dots** (add and remove only the shops that changed): more code
  for no visible gain: rebuilding a few hundred markers in one task paints
  once; the expensive part (pictures) is moved over by key.
- **Fit when a layer adds items out of sight**: moves the map under the
  player's hand, which is what they asked us to stop.
