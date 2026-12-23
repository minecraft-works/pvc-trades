# ADR-065: Who Moves the Navigation Map, and When It Draws

## Status
**Implemented** - 2026-12. Its branch also drew the cart and route lists in
place and let the cart give way to a stop's map (`giveWay()`); those are part
of the one rendering and focus design of ADR-066 §7.

## Context

The navigation map (live navigation, shown in the Route view since ADR-058)
follows the player: every animation frame its follow mode sets the view on
the player, at a zoom from their altitude. Three things went wrong, each
patched where it showed:

1. **The user's moves were taken back.** Only a drag (`dragstart`) switched
   the map to manual mode. A zoom by the wheel, a pinch, a double click, the
   keyboard (+/−, arrows) or a box zoom was undone on the next frame: the map
   fought the user. Listening to each kind of gesture would miss the next one
   Leaflet adds.
2. **A hidden map kept moving and loading tiles.** The frame loop ran while
   the Route view was left for another view (navigation goes on there), so
   the hidden map was moved 60 times a second and requested the tiles around
   the walking player from the community map server, which the runtime
   constraints forbid (ADR-009/010: request only what is visible). Standing
   still, the same view was set every frame: a `moveend` and a redraw of
   every layer each frame.
3. **A new map forgot the player.** The map is rebuilt when its world
   changes (a portal in auto mode, the world toggle). Each caller patched up
   part of what a new map needs: the start centred it, the toggle centred it
   in follow mode, the portal skipped the marker update; none drew the
   player's marker, the line to the next stop or the game mod's extras, which
   came back only with the next position (with the player stream, none comes
   while the player stands still). Every map was also first fitted to the
   route and its tiles requested, then moved to the player.

## Decision

### 1. The app's moves are marked; any other move is the user's

`map/map-camera.ts` holds the rule for any Leaflet map: the app changes a
view only through `moveAsApp(map, move)` (or `setViewAsApp()`, which also
does nothing when the map shows that view already, to the pixel, at the zoom
the map would snap to). `onUserMove(map, listener)` hears every `zoomstart`
or `movestart` that starts outside such a move: whatever the gesture, it is
the user's. The navigation map hands itself to the user on it (manual mode,
the follow button to come back), as a drag did. `followMinZoom()` (both maps)
raises the zoom to a new limit as the app.

An app move lasts until it ends, not until its call returns. Leaflet starts
some moves after the call: an animated zoom (`setMinZoom` raising the zoom,
`setZoom`, a zooming `fitBounds`) fires its `zoomstart`/`movestart` in the
next animation frame, and an animated pan or flight fires `moveend` later.
The navigation map's own zoom limit, raised as the map was sized, therefore
looked like the user's zoom and switched follow mode off. `moveAsApp()` now
watches the move its call starts: the map stays the app's until that move's
`moveend`; a call that started nothing yet gets the next frame (Leaflet's)
to start one, and is over then if it did not (a no-op: the zoom already
within the limit, the same view). So any animated app move, now or later,
is the app's without code of its own.

### 2. The Route view owns the map's visibility

The Route view tells navigation when its map shows (`liveNav.showMap()`)
and hides (`hideMap()`), kept as `NavState.shown`. Hidden, the frame loop
stops and the tile loader requests nothing (also on a resize while hidden);
the player's position, the arrival and the route still follow the feed.
Shown again, the map is measured, follows the player again (follow mode) and
loads the tiles of its view.

### 3. A new map draws everything, then gets its view once

`nav-map.initNavigationMapDialog()` builds the map, its stops and route line,
and `frameNavMap()` gives it its first view when it shows (`NavState.framed`):
on the player when following them, else fitted to the route; then it draws
the player's layers (`navUpdatesHandler.drawPlayerLayers()`: marker, line to
the next stop, the game's extras) and loads the tiles of that view only. A
map built while hidden (a portal crossed away from the Route view) waits for
the view to show. The callers (start, portal, world toggle) only ask for a
new map.

### 4. The stops' markers are kept, not redrawn

The route's markers were removed and drawn again whenever the order changed
(a dynamic route as the player walks) or a stop was collected: a marker
focused by keyboard lost the focus and its tooltip. They are now kept by
stop (`navigation/nav-stop-markers.ts`): a redraw moves them, draws an icon
again only when its number or look changed (a `DivIcon` keeps its element),
removes the markers of stops that left the route, and the route line takes
its new points (`setLatLngs()`), as the shop map's player layer keeps its
players by name.

### 5. One navigation, one session

What a navigation learns while it runs was kept in the closures of the
modules that learned it (the shop whose list the tooltip showed, the stop
being reached and its dwell timer, the stops held after an untick, where the
route was last planned from) and in `NavState.game`. End route reset only the
map and the route, so the next navigation started with the last one's
memory: started again at the same shop, its list never showed, since it
"already had"; a dwell timer could fire into it.

A navigation is now a session (`navigation/nav-session.ts`,
`NavState.session`): `startNavSession()` makes a new one at every start and
`endNavSession()` ends it at End route with the map and the route. A module
keeps its per-navigation state in its own part of the session
(`sessionPart(create)`: made new the first time each session asks), runs its
timers with `sessionTimeout()` (none fires after the session ended) and
undoes what it showed on the session's `signal` (the tooltip hides). State
that must outlive navigations (the settings, the route progress) stays in
the stores.

### 6. The line to the next stop starts at the marker (2026-12)

The dashed line from the player to the next stop was removed and made again
from the raw reported position at every position update, while the player's
marker glides there (ADR-011): after each update the line started ahead of
the marker until the next one, and each update added and removed a layer.

The line is now one polyline per map (`navigation/nav-next-stop-line.ts`,
`NavState.nextStopLine`), made when the map first has the player and a next
stop (`drawPlayerLayers()` or an update) and removed with the map: End route
(`endNavSession()`), a new map for another world (portal, world toggle). Its
two ends have one owner each. The start is wherever the marker is drawn:
`nav-player-marker.ts` moves the marker only through `placeMarker()`, which
moves the start with it in the same call, so the frame loop's glide, an
update and a hidden map's update (no frame loop, §2) all keep them together;
an unchanged start costs nothing per frame. The end is the next stop,
`setLatLngs()` only when that stop changes (`updatePlayerToNextLine()`);
with none left the line draws nothing until there is one again.

## Consequences

- Any new gesture or control that moves the navigation map hands it to the
  user without code of its own; any new app move must go through
  `moveAsApp()`/`setViewAsApp()`, or it will be taken for the user's.
- Following a player who stands still costs nothing per frame; leaving the
  Route view costs no tiles and no frames.
- A new layer the navigation map draws from the player's state goes in
  `drawPlayerLayers()`, and every new map has it at once.
- A module's state that belongs to one navigation goes in a `sessionPart`,
  never in a `let` of its factory: it cannot outlive the navigation.
- Whatever is drawn from the player's position on the navigation map moves
  with the marker (`placeMarker()`), never from the raw position, and is
  made once per map, never per update (§6).
- Scenarios in `features/live-navigation.feature` (zooming by key and wheel,
  leaving the Route view while the player walks, the world toggle with the
  clock paused, a focused stop marker while the order changes, the dotted
  line starting at the gliding marker frame by frame and staying one line),
  `features/shop-tooltip.feature` ("A new navigation shows the list again at
  the shop where the last one ended"), `map/map-camera.test.ts` and
  `navigation/nav-session.test.ts` guard the rules.
