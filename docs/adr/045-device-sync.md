# ADR-045: Device Sync

## Status
**Implemented** - 2026-12

## Context

A player's cart, route progress, watchlist, hidden shops and player name lived
in one browser's localStorage. Players plan on a laptop, shop with a phone next
to the game, and want the route in the game itself through a client mod
(a separate Fabric project). Share links (ADR-031) copy a cart once; they don't
keep anything in step.

Signing in with the Minecraft account was considered: Microsoft OAuth for
Minecraft needs an app approved by Mojang (new Entra apps are refused with
"Invalid app registration"), and the site would hold Microsoft tokens. Nothing
synced needs a proven identity: it is the player's own data.

## Decision

### 1. Accounts without login: a paired device token

Turning sync on creates an account (128 random bits) and a token for the
device (`<account id>.<256-bit secret>`). Another device joins with a pairing
code (8 characters of Crockford base32, five minutes, single use) made on a
device that is already in, typed in Sync, opened as a `#pair=<code>` link, or
entered in the game mod. Each device has its own token; the server stores only
the SHA-256 of secrets and codes. A device can be removed (its sockets close
with 4003), and the account deleted. Code claims and account creation are
rate-limited per IP address (`[[ratelimits]]`, 10 a minute, refusing when the
limiter fails). Tokens never travel in URLs, which Workers Logs record: HTTP
uses `Authorization: Bearer`, the WebSocket sends the token in its first
message (the URL carries only the account id, which grants nothing).

### 2. One Durable Object per account

`workers/sync` (`pvc-sync`) routes requests to a SQLite-backed Durable Object
per account (`SyncAccount`; the Free plan has only SQLite-backed objects) and
one `PairingDirectory` for the codes. An account's tables are created when it
starts, so a request for an unknown id stores nothing (and connecting to a
deleted account gets `revoked`). The account's object holds:

- `entry (c, k, v, rev, at)`: the value of every entry as JSON (`''` once
  deleted: a tombstone, kept 30 days so a device that was away learns of it),
  and the revision of the `ops` message that last changed it;
- `device`: id, secret hash, name, kind (`web` or `mod`), created, last used;
- `applied`: the ids of each device's last 100 `ops` messages, so a message
  sent again after a lost acknowledgement is not applied over a later change
  of another device (ids are random: two tabs of one browser are one device);
- the WebSockets of its devices, accepted with the Hibernation API: an idle
  object is not billed, and pings are answered by the runtime
  (`setWebSocketAutoResponse`) without waking it.

D1 would need polling from the account-wide Workers budget, and KV allows a
thousand writes a day and is eventually consistent. A daily alarm prunes old
tombstones and deletes an account nobody used for a year.

### 3. Collections and merging

| Collection | Key | Value |
|------------|-----|-------|
| `cart` | trade key | `{ q, t }`: quantity and a snapshot of the trade (place, result, costs, shop, owner) for the mod, which has no shop data |
| `route` | `plan` | `{ order, at }`: the cart's trade keys in the Route tab's order |
| `progress` | trade key | `true`: the stop is collected |
| `watchlist` | lowercase item name | `{ addedAt, alert? }` |
| `hidden` | `owner:<name>` / `shop:<place>` | `{ owner, name?, place? }` |
| `prefs` | `player`, `flipAlerts` | player name; `true` |

Alert reference prices, notifications, recent searches and view settings stay
per device. Values are absolute; the server applies messages in arrival order, last write wins per entry, and every
message that changes something gets the next revision. A message is refused
whole when a value is invalid or a collection would exceed its limit (cart 60,
like share links; watchlist and hidden 500).

### 4. The web client: changes are differences from the baseline

`src/sync/sync-engine.ts` keeps three things per device (saved in
`shop-trades-sync-state`): the server's entries as last heard (`known`) and
their revision, the changes not yet acknowledged (`pending`), and per
collection the **baseline**: the store's entries when they last matched the
account. A store change sends only the difference from its baseline, so:

- a device never deletes an entry it can't show (a cart trade not sold any
  more stays in the account; the Sync dialog lists it with a Remove button);
- showing the account's data in a store is not taken for a user's change;
- edits made offline, or before the sync code loaded, are sent on the next
  connection (`hello` carries the revision seen; the server answers with what
  changed since, or everything when that revision is unknown or older than
  the pruned tombstones, and with the ids of the device's applied messages,
  which are dropped instead of sent again).

The stores show `known` with `pending` on top. Before showing remote data in a
store, its own changes are taken first so they are not overwritten. The cart
waits for the data loader's `whenFresh()`: a trade key is matched with the
trades sold now; one whose price changed is replaced by the current trade
(through `resolveShare`, ADR-031) and the replacement is synced. Progress
waits for the cart, whose keys it refers to. Hidden shops stay a personal view
(ADR-042): synced within the account only, never shared or sent to the shop
data worker.

**Pairing replaces local data**: a joining device starts without a baseline,
so it sends nothing until it showed the account's data; the dialog names what
will be replaced (cart, watchlist, hidden shops) and asks first. The device
that turns sync on uploads its data.

### 5. The route, the game mod and presence

The web publishes `route.plan` after the user's own cart changes, and once its
cart shows the account's (never from a cart it is still loading). The mod
reads `cart`, `route` and `progress`, writes `progress` when the player
arrives (and may change the cart), and sends `presence` (player, position,
world, yaw) while a web page listens (the server sends `watchers` counts): up
to four a second while moving or turning, every 5 s while standing still.
Presence is relayed, never stored, and dropped above four a second per
device. The page puts a reported position (fresh for 15 s) over the map
server's player list in the player feed (`map/player-presence.ts`), so live
navigation, its starting position and Nearby use the mod's exact position and
fall back to the map server's.

### 6. Lazy code and the Free plan

Only `app/sync-setup.ts` is in the initial bundle: the button (shown when
`syncUrl` is set), taking `#pair=` out of the address before the URL sync,
and resuming on a paired device after the first data load. The rest is the
`sync-lazy` chunk. The socket pings every 50 s and closes after the page is
hidden for a minute; it reconnects with backoff, on `online`, and when the
page is shown. Incoming WebSocket messages bill 20:1, so an hour of mod
presence is at most 720 Durable Object requests (four a second while moving):
some 140 mod-hours of non-stop moving a day fit in the 100k, far more than a
few players use. Workers Logs sample 10 % (every message is an invocation).

The protocol is documented for the mod in `docs/sync-protocol.md`, with an
example of every message and value in `docs/sync-protocol/examples/`; the
unit tests validate the examples with the schemas both the client and the
Worker use (`src/sync/sync-protocol.ts`), so the three stay in step.

## Alternatives

- **Microsoft / Minecraft login**: needs Mojang's approval of the app, and
  Microsoft tokens on the site. Proving the Minecraft identity later can go
  through the mod (the session server's join check) without changing sync.
- **Discord login**: identifies a Discord account, which says nothing about
  the Minecraft player and adds nothing for the mod.
- **Merging on pairing**: more to explain and to get wrong; the player chose
  "pairing replaces local data".
- **D1 or KV**: see section 2.

## Consequences

- The site keeps user data on a server for the first time: what is listed in
  section 3 and the device names; no email, IP address or Minecraft login.
  The Sync dialog says so, and offers deleting it.
- A leaked token gives edit access to that account until the device is
  removed. Connections beyond 30 per account push out sockets that never said
  `hello` first, with code 4008 (reconnect), never 4001/4003 (forget the token).
- Two tabs of one browser are one device and save the same sync state; the
  last tab to save wins it, as with the stores themselves.
- Exceeding the Free plan's daily Durable Object requests stops sync for
  everyone until 00:00 UTC; the page falls back to the map server's positions
  and keeps changes pending.
- Telemetry must never read the sync keys or `location.hash` (ADR-028).
