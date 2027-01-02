# ADR-050: Route Modes, Dynamic and Static

## Status
**Implemented** - 2026-12. Shared by the website and the game mod through
device sync (ADR-045).

## Context

On 2026-12-12 the game mod and the live map sent the player to different
shops. Three orders were in use:

- the site's distance readout and arrival check: the open stops, planned
  from the player;
- the site's dotted line to the next stop: every stop, collected ones too,
  planned from the player, then the first open one (a collected stop nearby
  bent the order);
- the game mod: `route.plan.order`, which the site published at each cart
  change, planned from spawn, and never planned again.

The site also only re-planned when the player moved more than 10 blocks
between two position updates, which a walking player never does.

## Decision

The route has a mode, kept on each device (`stores/route-plan-store.ts`) and
in the synced route value (`{ order, at, mode, fixed }`,
docs/sync-protocol.md). The site and the mod order the open stops (cart
quantity above zero, not collected) the same way:

- **Dynamic** (the default; also a value without `mode`): the stops a flip
  or trade chain put first (`step`, ADR-047; `fixed` keys at the start of
  `order` for the mod) in their order, then the rest in the shortest order
  from the last of those or from the player: nearest neighbour (the earlier
  cart item wins a tie) and 2-opt on the open path (ADR-004), which keeps
  the first stop: the nearest one. (2-opt may otherwise visit a stop 20
  blocks away later because the whole route gets shorter; re-planning every
  10 blocks then flipped the next stop between that shop and one 240 blocks
  away, 2026-12-13.) It is planned
  again when the player has moved more than 10 blocks on x or z since the
  last plan, changes world, or the cart, progress or route changes. Without a
  position it starts at spawn. Collected stops come first, unnumbered.
- **Static**: the saved order holds, collected stops in their place. A
  trade the cart gains goes where it adds the
  least walking, after the chain's stops; a chain's new steps follow its
  steps (`cart/static-route.ts`). Removing a trade never reorders the rest.

Choosing static keeps the route as shown at that moment (the dynamic order
from the player while navigating). **Re-plan** makes a static route the
shortest now and keeps it. The Route tab shows the switch; the chain's note
("Stops 1–3 come first…", with Shortest route) only explains a dynamic
route. The mod switches with `/pvctrades route dynamic|static`.

Every view takes the next stop from one list (`currentRoute`): the distance,
the arrival check and the dotted line.

A stop is reached once the player has stood within 4 blocks of it
(horizontally and vertically, in its world; strictly closer than 4, so
exactly 4 blocks away is not at it) for 5 seconds without leaving (it was 8
blocks at once, which ticked off shops the player only walked past in dense
areas). The site checks the next stop again 5 seconds after arriving, as
the player feed sends nothing while the player stands still; the mod checks
every open stop the same way. A feed without the player (offline, or the map
server can't be reached: the feed then has no players) stops the count
(2027-01): where they stand is unknown, so their last position ticks nothing
off, and the 5 seconds start over at the next position. While the mod reports the player's position,
only the mod ticks stops off. A mode or static order from another
device or the mod is taken in when it arrives (`onReceived` of the sync
client); the site publishes the route after every cart change, mode change
and re-plan, a static one with the order the cart's changes gave it.

**A stop unticked by hand stays open while the player stands at it**
(2026-12-15): when a stop's progress entry is removed (unticked, on any
device) while the player is within its arrival area, it is not reached
again by standing there until the player has been outside that area (4
blocks or more away horizontally or vertically, or in another world) at
least once since it was unticked; then the 5 seconds count again. Without
it, unticking a stop the player stands at undid itself 5 seconds later. The
site keeps the held stops in `navigation/nav-arrival.ts`
(`holdUntickedStops()` in `routing/navigation-helpers.ts`, measured when
the progress changes and at every position); the mod keeps the same rule in
its `ArrivalTimer`/`RouteTicker`.

**A stop ticked off is bought** (2026-12-21): ticking a stop off (on
arrival, in the game or on the site, or by its dot or marker) means the
player bought it, so it leaves the cart. The sync server turns a `progress`
put into deletions of the cart entry and the progress entry, sends them to
the other devices and, after its `ack`, to the sender (`buyTickedOff()` in
`workers/sync/account-entries.ts`); the site takes a stop it ticks off out
of its own cart at once, with an Undo toast that puts the line back
(`removeBought()`, `cart/cart-undo.ts`), and on load takes out stops it kept
ticked off from before. Before, a stop bought in the game left the mod's
list but stayed in the site's Cart tab until the player removed it by hand.
An untick is gone with it: Undo is the way back, and the hold rule above
keeps a stop put back while the player stands at it open until they leave.
Old clients need no change: they apply `changes` whoever sent them, and the
echo comes after the `ack`.

**A stop whose shop sold out is marked, and stays** (2027-01-01): the cart
keeps a line's trade as it was added (ADR-041), so a stop outlives its
trade. When the current shop data has no tradable offer of the stop's item
at its shop (`isTradable()`: the trade is gone, its stock ran out or its
chest is full, ADR-038; a new price doesn't count), the Route tab marks the
stop "Sold out" and the route map draws its marker faded, with "(sold out)"
in its tooltip (`cart/stop-availability.ts`). The stop keeps its place:
the player decides whether to go (the stock may come back) or to remove it.
Every shop data load marks the stops again (`Navigation.shopDataChanged`).
Before, the route kept pointing at such a stop without a word.

## Alternatives

- **The site publishes the live order while navigating**: the mod would
  follow only while a browser navigates.
- **Dynamic without the chain's order**: the shortest route overall, but a
  chain's step needs what the step before it gave.

## Consequences

- Both sides must keep the same optimiser: a change to
  `src/routing/route-optimizer.ts` needs the same change in the mod's port.
- Old mods read `order` as before; for a dynamic route that is the from-spawn
  plan, as it was.
