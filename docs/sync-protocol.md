# Device sync protocol, version 1

The contract between the sync Worker (`workers/sync`, `pvc-sync`), the web app
and the PVC Trades game mod (a separate Fabric project). Why it works this way:
[ADR-045](adr/045-device-sync.md); how contracts are kept and changed in both
repositories: [ADR-051](adr/051-contracts.md). The schemas are in
[`src/contracts/`](../src/contracts/) (`sync-messages.ts`, `sync-values.ts`,
`sync-devices.ts`, `sync-tokens.ts`, `reported-shops.ts`,
`map-art-reports.ts`, the numbers in `limits.ts` and `route.ts`); every
message and value has an example in
[`sync-protocol/examples/`](sync-protocol/examples/), which the unit tests
validate. The mod's tests should read the same files, and the generated
[`contracts/`](contracts/): a JSON Schema per message, body and value
(`sync-client-message.schema.json`, `sync-value-route.schema.json`, …), the
shared numbers ([`constants.json`](contracts/constants.json)) and the route
vectors (`route-vectors.json`, `cart-order-vectors.json`,
`static-route-vectors.json`).

**Compatibility:** the server keeps accepting version 1 (`"v": 1` in `hello`).
A change that would break a version 1 client gets a new version. Clients must
ignore fields and message types they don't know. The examples of a newer
device or server show what each side does:

| Example | Answer |
|---------|--------|
| [`client-unknown-type`](sync-protocol/examples/client-unknown-type.json) | `error { code: "invalid" }`; the socket stays open |
| [`client-unknown-field`](sync-protocol/examples/client-unknown-field.json) | As without the field: the other devices get the `presence` without it |
| [`client-hello-unsupported-version`](sync-protocol/examples/client-hello-unsupported-version.json) | `error { code: "invalid" }`; the socket stays open and unauthenticated: send `hello` again with a version the server speaks, anything else closes it (4001) |
| [`server-unknown-type`](sync-protocol/examples/server-unknown-type.json) | A client ignores it (so a client older than [`devices`](sync-protocol/examples/server-devices.json) ignores that) |
| [`server-unknown-field`](sync-protocol/examples/server-unknown-field.json) | A client reads the message (an `ack`) and ignores the field |
| [`server-changes-unknown-collection`](sync-protocol/examples/server-changes-unknown-collection.json), [`server-welcome-unknown-collection`](sync-protocol/examples/server-welcome-unknown-collection.json) | A client reads the message and ignores the entries of the collection it doesn't know (see below) |
| [`client-ops-unknown-collection`](sync-protocol/examples/client-ops-unknown-collection.json) | `error { code: "invalid" }`: the whole `ops` is refused and nothing changes; the socket stays open |

**Collections a client doesn't know.** A newer server may hold collections
a version 1 client has never heard of, and sends their entries in `welcome`
and `changes` like any other. A client must:

- read an entry's `c` as any string, not as a closed list (the JSON Schema
  of the server's messages says `"type": "string"`; only `ops` lists the
  collections), and its `k` as any string;
- skip each entry whose collection it doesn't know (or whose key isn't 1–200
  characters), and handle the rest of the message as usual: the `rev`, `by`,
  `full`, `applied` and `watchers` count even when every entry was skipped;
- never store, send back or delete such entries: on `full: true` it drops
  only the entries of the collections it knows, and it never sends `ops`
  for a collection it doesn't know.

The server refuses `ops` with an entry of a collection it doesn't know, so a
new collection is added to the Worker first and to clients after.

Base URL: `https://pvc-sync.minecraft-works.workers.dev`. Every answer is
`Cache-Control: no-store`. Browsers from other origins are refused; the mod
sends no `Origin` header.

## Pairing the mod

1. The player opens Sync in the web app and clicks **Add a device**: it shows
   an 8-character code such as `ABCD-EFGH` (Crockford base32: no I, L, O or
   U; case, spaces and dashes don't matter; O, I and L read as 0, 1 and 1).
   It works once, for five minutes.
2. The player types `/pvctrades pair ABCD-EFGH` in the game. This is a client
   command: it is never sent to the game server.
3. The mod sends `POST /pairing/claim` with
   [`{ "code", "name", "kind": "mod" }`](sync-protocol/examples/http-register.json)
   and gets [`{ "token", "deviceId" }`](sync-protocol/examples/http-credentials.json)
   (201). It stores the token in its config directory; it is the only
   credential. 404 `unknown-code`: wrong, used or expired. 429: too many tries
   from this network (10 a minute per IPv4 address or IPv6 /64), or too many
   wrong codes from everyone (1,000 in a 5-minute window; wait up to 5
   minutes). 409 `limit`: the account has 10 devices.

The mod can make codes for other devices too (`POST /pairing` with its token).
An account has one code at a time: it ends when a device joins with it (the
account's connected devices get [`devices`](sync-protocol/examples/server-devices.json)
with `joined`), when a new code is made for the account, or after its five
minutes. The web app counts those minutes on its own clock from when it asked
for the code (never later than the server, whatever the clock says), then
says the code expired and makes another only when asked (ADR-068).

## HTTP

| Request | Auth | Answer |
|---------|------|--------|
| `POST /accounts` `{ name, kind }` | none | 201 `{ token, deviceId }`: a new account with this device |
| `POST /pairing` | token | 201 [`{ code, expiresAt }`](sync-protocol/examples/http-pairing-code.json) |
| `POST /pairing/claim` `{ code, name, kind }` | none | 201 `{ token, deviceId }` |
| `GET /devices` | token | [`{ devices, self }`](sync-protocol/examples/http-devices.json) |
| `DELETE /devices/<id>` | token | 204; that device's token stops working |
| `DELETE /account` | token | 204; everything is deleted, every device is signed out |
| `POST /shops` [shop](sync-protocol/examples/http-shop.json) | a mod's token | 204 published; 202 `{ "status": "pending" }` when the account is not trusted yet (shown once the site owner trusts it); 403 `mod-only` for a browser's token, 400 `invalid`, 429 above 10 a minute per account or network (an IPv4 address or IPv6 /64) |
| `POST /map-art` [linked](sync-protocol/examples/http-map-art.json), [on its own](sync-protocol/examples/http-map-art-unlinked.json) | a mod's token | Same answers as `POST /shops`; 429 above 30 a minute per account or network |
| `POST /map-art/piece` [piece](sync-protocol/examples/http-map-art-piece.json) | a mod's token, or a trusted account's browser (laid out by hand: `seen` may be left out) | Same answers; 409 `{ "error": "missing-pictures", "missing": [hash] }` when a cell's picture wasn't sent yet. Counts towards the same 30 a minute |
| `POST /map-art/groups` `{ "maps": [hash], "to": "<id>" }` | a trusted account's token (the website's Arrange mode) | 204: the maps (1–1024, each once) are in that group made by hand for the Similar order (made if new; an id of 8–32 letters, digits, `_` or `-`), or without `to` back to the automatic grouping; every change is logged. 403 `not-trusted`, 400 `invalid` |
| `DELETE /map-art/groups/<id>` | a trusted account's token | 204: the group's maps go back to the automatic grouping (logged); 404 when there is no such group |
| `POST /map-art/stacks` `{ "photos": [hash or key], "to": "<id>" }` | a trusted account's token (the website's Arrange mode) | 204: the photos (pictures' hashes or larger pictures' keys, 1–128, each once) are in that stack of near copies made by hand (made if new; an id as for groups), `to: "apart"` sets each apart, and without `to` they go back to the automatic stacks; every change is logged (ADR-049 section 17). 403 `not-trusted`, 400 `invalid` |
| `DELETE /map-art/piece/<key>` | a trusted account's token | 204: the larger picture is off the website (its maps stay); 403 `not-trusted`, 404 when there is no such piece. A mod's report doesn't bring it back; laying it out by hand on the website does |
| `POST /map-art/seen` [places](sync-protocol/examples/http-map-art-seen.json) | a mod's token | Same answers as `POST /map-art`; places of pictures and pieces the Worker doesn't have are ignored. Counts towards the same 30 a minute |
| `POST /map-art/bundles` [bundles](sync-protocol/examples/http-map-art-bundles.json) | a mod's token | Same answers as `POST /map-art`. Counts towards the same 30 a minute |
| `POST /collectables` [items](sync-protocol/examples/http-collectables.json) | a mod's token | Same answers as `POST /map-art`; items that aren't the server's are left out, and 400 `invalid` when none is. Counts towards the same 30 a minute |

The token goes in `Authorization: Bearer <token>`, never in a URL. A token is
`<account id>.<secret>`: 22 and 43 base64url characters. `name` is 1–40
characters, `kind` is `web` or `mod`. Errors are `{ "error": "<code>" }`.

## WebSocket

`GET /ws?a=<account id>` (the part of the token before the dot) upgrades to a
WebSocket. All messages are JSON text with a `type`; a message is at most
16 kB.

The first message must be
[`hello`](sync-protocol/examples/client-hello.json): `{ "type": "hello", "v": 1,
"token", "since"? }`, where `since` is the last revision the device has
seen. The server answers with
[`welcome`](sync-protocol/examples/server-welcome.json): the device's id, the
current revision, and the entries changed after `since`, deletions included
(`full: false`); or every entry (`full: true`) when `since` is missing, newer
than the account or older than the deletions it still remembers (30 days).
On `full: true`, drop every entry the device had. `applied` lists the ids of
the device's last 100 `ops` messages the server applied: drop them from what
is waiting to be sent (their acknowledgement was lost with the connection).
A wrong token closes the socket with code 4001; a removed device or deleted
account gets [`revoked`](sync-protocol/examples/server-revoked.json) and code
4003 (also when connecting to a deleted account). Don't reconnect after 4001
or 4003: forget the token and ask the player to pair again. Code 4008 means
the account has too many connections, or the socket was silent too long after
opening: reconnect with backoff.

### Messages a device sends

| Type | Fields | Answer |
|------|--------|--------|
| [`ops`](sync-protocol/examples/client-ops.json) | `id`: unique for the device (a random integer up to 2⁵³), `ops`: 1–100 entries | `ack { id, rev }`, or `error { code, id }` and nothing changed |
| [`presence`](sync-protocol/examples/client-presence.json) | `player`, `x`, `y`, `z`, `world`, `yaw`?, `travel`?, `speed`?, `look`? ([with them](sync-protocol/examples/client-presence-travel.json)); or `player`, `gone: true` ([gone](sync-protocol/examples/client-presence-gone.json)) | none; passed on to the other devices |
| [`ping`](sync-protocol/examples/client-ping.json) | | `pong`; send exactly `{"type":"ping"}` (answered without waking the server) |

### Messages the server sends

| Type | When |
|------|------|
| [`welcome`](sync-protocol/examples/server-welcome.json) | After `hello`; `applied` (see above); `watchers` is the number of other connected devices |
| [`changes`](sync-protocol/examples/server-changes.json) | Another device changed entries: `rev`, `by` (device id), `entries` |
| [`ack`](sync-protocol/examples/server-ack.json) | Your `ops` were applied: the new revision (unchanged when nothing changed) |
| [`presence`](sync-protocol/examples/server-presence.json) | Another device's position ([with travel, speed, look](sync-protocol/examples/server-presence-travel.json)), or that its player is [gone](sync-protocol/examples/server-presence-gone.json): it said so, or the socket of a device that sent a position closed; `at` is the server's time (ms) |
| [`watchers`](sync-protocol/examples/server-watchers.json) | The number of other connected devices changed |
| [`devices`](sync-protocol/examples/server-devices.json) | The account's devices changed ([ADR-068](adr/068-device-list-pushed.md)): `joined` is a device that paired with a code (so the account's one pairing code is used up), [`removed`](sync-protocol/examples/server-devices-removed.json) one that was removed (its own sockets get `revoked` instead). Both are optional: a newer server may send neither, for another change. A device that shows the device list asks `GET /devices` again; one that shows a pairing code closes it on `joined`. Sent to every connected device of the account, the one that made the change too; since 2026-12, so an older client ignores it as a type it doesn't know |
| [`error`](sync-protocol/examples/server-error.json) | `unauthorized`, `invalid`, `limit`, `too-large`, `hello-first`; with `id` for a refused `ops` |
| `revoked`, `pong` | See above |

## Entries and merging

An account holds entries `{ "c": collection, "k": key, "v": value }`. In
`ops`, `changes` and `welcome`, an entry **without `v`** (or with `"v": null`)
is deleted. Values are absolute: send the new value, not a difference. A
message sent again with the same `id` is acknowledged without being applied
again, so it can't undo a later change of another device; never reuse an id
for different operations. The server applies `ops` in the order it
receives them and the last write of an entry wins. An `ops` message that
changes something gets the next revision; one with an invalid value, or that
would put too many entries in a collection, is refused whole.

| Collection | Key | Value | Most |
|------------|-----|-------|------|
| [`cart`](sync-protocol/examples/value-cart.json) | trade key | `{ q, t }`: quantity (0–9999) and the trade: `x`, `y`, `z`, `world`, `result`, `resultAmount`, `costs` (1–2 of `{ name, amount }`), `shop`?, `owner`? | 60 |
| [`route`](sync-protocol/examples/value-route.json) | `plan` | `{ order, at, mode, fixed }`: cart trade keys in visiting order, when it was planned (ms), the route's mode (`dynamic` or `static`; missing: `dynamic`) and how many keys at the start of `order` are a flip's or chain's steps (missing: 0) | 1 |
| [`progress`](sync-protocol/examples/value-progress.json) | trade key | `true`: ticked off, so bought: the server deletes it with the cart entry (see "Tick off stops"). Not ticked off: no entry | 60 |
| [`watchlist`](sync-protocol/examples/value-watchlist.json) | lowercase item name | `{ addedAt, alert? }` | 500 |
| `hidden` | [`owner:<lowercase name>`](sync-protocol/examples/value-hidden-owner.json) or [`shop:<x,y,z,world>`](sync-protocol/examples/value-hidden-shop.json) | `{ owner, name?, place? }` | 500 |
| [`bookmarks`](sync-protocol/examples/value-bookmarks.json) | opaque id | `{ x, y, z, world, label?, color, addedAt, disabled?, linked?: { x, y, z, world } }`: personal bookmark; `color` is `#rrggbb`, `disabled: true` hides it on the map and in-game while keeping it, `linked` optionally pairs an Overworld/Nether portal coordinate | 500 |
| `prefs` | [`player`](sync-protocol/examples/value-prefs-player.json), [`flipAlerts`](sync-protocol/examples/value-prefs-flip-alerts.json) | player name (≤ 32); `true` (off: no entry) | 2 |

Keys are at most 200 characters, values at most 1 kB of JSON (the route's 12 kB: it lists every cart key). A trade key is
`x,y,z,world,result,cost` plus `|amounts` and `#hash` of lore and
enchantments: treat it as an opaque id (item names may contain commas) and
read the place and items from the cart entry's `t`. Worlds are `overworld`,
`the_nether` and `the_end`; a Nether position × 8 is its overworld position.

## What the mod does

- **Show the route** ([ADR-050](adr/050-route-modes.md)): the open stops are
  the cart keys with `q > 0` and no `progress` entry, ordered by the route's
  `mode`, exactly as the web does, so both name the same next stop:
  - `static`: in `route.plan.order` (every cart key, collected ones too);
    open keys missing from it are put in:
    those with a `step` (a flip's or chain's) after the plan's last stop with
    a step, in step order, then each other one, in cart order, where it adds
    the least walking (from spawn before the first stop) after those
    (`src/cart/static-route.ts`).
  - `dynamic` (or no `mode`): first the open stops among the first `fixed`
    keys of `order`, in that order (a flip's or chain's steps); then the
    other open stops in the shortest order from the last of those, or from
    the player: nearest neighbour from that start (the earlier cart entry wins
    a tie) improved by 2-opt on the open path that keeps the first stop (a
    swap must save more than 0.001), distances the 2D distance of x and z with nether coordinates × 8
    (`src/routing/route-optimizer.ts`; [`route-vectors.json`](contracts/route-vectors.json)
    and [`cart-order-vectors.json`](contracts/cart-order-vectors.json) hold
    inputs with the orders the web computes for them, and
    [`static-route-vectors.json`](contracts/static-route-vectors.json) the
    web's static order, ADR-051). Plan again when the player has moved
    more than 10 blocks on x or z since the last plan, changes world, or the
    cart, progress or route changes.
  Keys missing from the cart are stale: skip them. The web publishes the
  route after each cart change made there and when the player changes the
  mode; a static route's `order` keeps its stops' places as the cart changes.
- **Change the mode** (the player asks): send the whole `plan` with `at` =
  now. To `static`, freeze what the player sees: `order` the collected cart
  keys first (in the old order), then the open stops in the current order,
  `fixed` 0. To `dynamic`, keep `order` and `fixed`.
- **Show a stop as a trade line**, as the web does: what to hand over, "→",
  what you get, each in all (amounts × `q`), then the shop, e.g.
  `7× Diamond block → 1728× Emerald block · ORES`; two costs join with
  " + ". Left to right in the order it happens, the get side the stronger
  one (AGENTS.md, `src/trade-line.ts`); never "get ← give".
- **Tick off stops:** when the player has stayed within 4 blocks of a stop
  (horizontally and vertically, same world; strictly closer than 4, so at
  exactly 4 blocks the player is not at it) for 5 seconds without leaving
  (`ARRIVAL_DISTANCE`, `ARRIVAL_DWELL_MS` in
  [`constants.json`](contracts/constants.json)),
  send `ops` with `{ "c": "progress", "k": <trade key>, "v": true }`
  ([ADR-050](adr/050-route-modes.md): walking past a shop doesn't tick it off).
  **A stop ticked off is bought:** the server stores no `progress` entry but
  deletes the cart entry and any `progress` entry of that key instead
  (2026-12-21). Every other device gets those deletions as `changes`; the
  sender gets its `ack` and then a `changes` with the same deletions (`by`
  its own id). So the stop leaves the cart and the route on every device,
  the web's Cart tab included. A web page that ticks a stop off (on arrival,
  or its dot or marker) takes it out of its cart itself, with an Undo that
  puts the line back. A stop whose `progress` entry is deleted (as one just
  bought) while the player is within its 4 blocks stays open while they
  stand there, should its cart entry come back (that Undo, or added again): it is ticked off by standing only after the player has been
  outside those 4 blocks (or in another world) at least once since; then
  the 5 seconds count again.
- **Cart changes** are allowed (`q` changes, deletions); send the whole value.
- **The player name:** set `prefs.player` to the player's name after pairing
  (when it differs), so the web knows who "me" is.
- **Presence:** only while `watchers > 0`, send the player's whole position
  (never a difference): when it moved half a block, turned 10° or changed
  world, at most every 250 ms (four a second; `PRESENCE_MIN_INTERVAL_MS`), and every 5 s while standing
  still, so the web knows the game is still there; send at once when
  `watchers` goes from 0 to more. The web uses it for live navigation and
  Nearby instead of the map server's delayed positions, and falls back to the
  map server 15 s after the last one. Faster messages are coalesced so the
  latest position is relayed once the interval elapses.
  - `travel` (optional): how the player moves, the first that applies:
    `elytra` (fall flying), `boat` (any boat or raft), `minecart`, `horse`
    (a horse-like mount: horse, donkey, mule, skeleton or zombie horse, and a
    camel), `ride` (any other mount), `swim` (swimming or in
    water), else `walk`; the list is `PRESENCE_TRAVEL_MODES` in
    [`constants.json`](contracts/constants.json). A reader that gets a value
    it doesn't know treats it as absent (the web shows its dot).
  - `speed` (optional): horizontal blocks a second in the player's own world
    (in the Nether, Nether blocks), averaged over about the last second,
    0–200, one decimal. The web counts a Nether speed ×8 against its
    overworld distances (ADR-008). It never triggers a send by itself but
    rides along on every one; a change of `travel` or `look` is due at once
    (still at most every 250 ms).
  - `look` (optional): `{ x, y, z, world }`, the shop place the player looks
    at in the game, as the shop deals and the shop feed give it; absent: no
    shop (the mod sends it only while its shop deals are on). The web
    highlights that shop on its navigation map.
  - **Leaving the trade server**: send one
    `{ "type": "presence", "player", "gone": true }` while `watchers > 0`,
    before closing the socket for that reason; the web falls back to the map
    server at once. When the socket of a device that sent a position closes
    without one (the game closed, the network went), the server tells the
    other devices itself (a `gone` with the last position's player), unless
    the device has reconnected and reported on a newer socket by then. A page
    older than `gone` can't read it (no coordinates) and ignores it, as it
    ignores any message it can't read.
- **Report a server shop** the website doesn't list ([ADR-048](adr/048-reported-shops.md)):
  only when the player asks (a button on its trade window), and only when no
  shop of the shop deals is within a block of the shopkeeper. Send `POST /shops`
  with the shopkeeper's name tag, block (whole numbers, `y` −64…320) and world,
  and every offer of the window: 1–64 trades of 1–2 `costs` and a `result`.
  An item is `type` (the item id in capitals without namespace: `PAPER`),
  `name` (custom name as plain text, `""` for none), `lore` (plain text, at
  most 16 lines of 256 characters), `enchant` (`{ "minecraft:efficiency": 1 }`,
  at most 16) and `amount` (1–999); the whole body at most 16 kB (send fewer
  trades rather than be refused). From a trusted account (204) the website
  lists it among the admin shops within about 5 minutes; at a place the mapper
  knows, it adds the trades the mapper lacks. Any other account gets 202
  `pending`: tell the player it waits for review.
- **Add map art pictures** ([ADR-049](adr/049-map-art-pictures.md),
  [map-art.md](map-art.md)): keep the pictures of locked maps the server sent
  (in the inventory, in item frames, offered in a trade window), and only when
  the player asks, send `POST /map-art`, one picture each: `map` `{ id, colors }`
  (the map id and base64 of the 16,384 colour indices, raw deflate; any level:
  only the inflated indices count), `name` (the map's own custom name, `""` for
  none) and `seen` `{ x, y, z, world, kind }` (where the player saw it: the item
  frame's block, or the player's for a map carried or in a trade window; `kind`
  is `frame`, `inventory` or `trade`: only a frame's place is listed as where
  the picture can be seen).
  **Linking is optional:** when the picture is a listed shop's `FILLED_MAP` or
  bundle offer (`BUNDLE`, `RED_BUNDLE`, …; the shop deals' `type` and `name`),
  add the **shop deals'** place of the shop (`x`, `y`, `z`, `world`), `item`
  `{ type, name }` as the feed writes it, and for a bundle `part` (its slot, 0
  first) and `parts` (how many maps it holds): all of them or none
  ([linked](sync-protocol/examples/http-map-art.json),
  [on its own](sync-protocol/examples/http-map-art-unlinked.json)). A picture
  without a link must have `seen`. Every published picture is in the website's
  Map Art gallery; a linked one also shows with the trade. Sending a picture
  again with a link (after sending it on its own) adds the link. The body at
  most 32 kB. The Worker refuses (400) a picture that isn't 16,384 indices
  below 248, or is all transparent. 204 published, 202 `pending` as for shops.
- **Larger pictures** (pieces): maps in item frames side by side on one wall
  (frames facing the same way, on neighbouring blocks of one plane) are one
  picture. Send each map with `POST /map-art` first, then `POST /map-art/piece`
  with `width`, `height` (1–16), `cells` row by row from the top left as seen
  facing the wall (`{ hash, rotation }`, rotation the map's quarter turns
  clockwise in its frame, 0–3, or `null` for an empty frame), at least two
  maps, `seen` (the top-left frame's block) and `name` (the name its maps carry
  most). 409 `missing-pictures` lists the hashes the Worker doesn't have yet:
  send those and try again. On 429, wait a minute and go on. Space every
  map art request (`POST /map-art`, `/piece`, `/seen`, `/bundles`) at least
  2.5 s apart, so a queue stays within the 30 a minute (`MAP_ART_PACING` and
  `RATE_LIMITS` in [`constants.json`](contracts/constants.json)). A piece a
  player removed or laid out again on the website stays as they left it: a
  mod may send its pieces again whenever it likes. A piece with any map of a
  picture laid out by hand is answered as usual but not shown; its `seen`
  becomes a place of that picture.
- **Places** (where map art can be seen): the website lists up to 10 item
  frames per picture and per piece, newest first. Once a picture or piece is
  sent (published or pending), whenever the player sees it in an item frame
  more than 8 blocks (on any axis, or in another world) from every frame place
  sent for it before, send that place with `POST /map-art/seen`: `pictures`
  `[{ hash, seen }]` and `pieces` `[{ key, seen }]` (`key` as the piece's key
  above, `seen` `{ x, y, z, world }`: the frame's block, a piece's top-left
  frame), 1–32 places in all
  ([example](sync-protocol/examples/http-map-art-seen.json)). The first
  `POST /map-art` with a frame's `seen` and every `POST /map-art/piece` count
  as places too, so don't send those again. Collect new places and send them
  at most once a minute; keep them for the next try after a failure or 429.
- **Bundles of map art**: when a listed shop's trade window offers bundles
  (any colour) holding filled maps, send `POST /map-art/bundles` with the
  shop deals' place of the shop (`x`, `y`, `z`, `world`) and `bundles`
  `[{ type, name, maps }]` (as the feed writes `type` and `name`; `maps` how
  many filled maps it holds, 1–64, the `parts` of its slots), 1–64 bundles
  ([example](sync-protocol/examples/http-map-art-bundles.json)), whether or not
  their pictures are known: the website then marks them as map art nobody sent
  yet. Once per shop and game session, and again when its bundles change.
  A trusted report drops the pictures of slots past a bundle's `maps`.
- **Collectables** (ADR-057 section 6): the server's own items the player
  sees, which the website's Collectables page lists. An item is the server's
  when it has lore (a line with more than `§` codes and spaces), an
  enchantment on an item that can't be enchanted, a level above the
  game's highest, custom potion effects (`potion_contents.custom_effects`) on
  a potion (`POTION_TYPES`, e.g. vote potions), or when its type is rare by
  nature (the dragon egg):
  `SERVER_ITEM_RULES` in [`constants.json`](contracts/constants.json) has
  the lists (gear, what else takes enchantments, potions, the rare types, what
  is left out: shulker boxes, bundles, maps, written books). Send
  `POST /collectables` with `items`
  `[{ type, name, lore, enchant, effects?, color?, seen? }]`, 1–10 items
  ([example](sync-protocol/examples/http-collectables.json)): `type` and
  `enchant` as the feed writes them, `name` the custom name as plain text
  (`""` for none), `lore` its lines with the game's `§` codes (up to 16 of
  256 characters), `effects` its custom potion effects (`[{ id, amplifier,
  duration }]`, up to 16; `id` with namespace, `amplifier` 0–255, `duration` in
  ticks or −1 for infinite), and optional `color` (24-bit RGB `0–16777215`) for
  a potion's liquid tint. Read the items in the player's inventory, in the
  containers they open and in the trade windows of shops, without `seen`:
  nothing tells where anyone keeps their things. An item in an **item frame
  or item display** (also in private land or claims) comes with `seen`
  `{ x, y, z, world }`, the frame's block, and again whenever it is seen more
  than 8 blocks from every place sent for it before. A **rare block placed
  in the world** (a type of `RARE_TYPES`) comes the same way: its type, `name`
  `""`, no lore or enchantments, and `seen` its block. Look for them only in
  the loaded chunks near the player, at most every few seconds, and skip a
  chunk section whose block palette doesn't have one. Never read what other
  players wear or hold. Send each item (its type, name, lore and
  enchantments) once a game session, and each place once; collect them and
  send at most once a minute, paced with the map art requests. Keep them for
  the next try after a failure or 429; drop them on 400.
- **Reconnect** with backoff (1 s doubling to 60 s, with jitter), and send
  `hello` with the last revision seen; drop the pending `ops` whose ids are in
  `welcome.applied`, then resend the rest with their ids. Ping every 50 s so idle connections stay open.
- **Devices:** the mod shows neither the device list nor a code it made, so
  it ignores `devices`, as any message it has no use for. A mod that shows
  them asks `GET /devices` again on `devices`, and closes a code it shows on
  `joined`.
