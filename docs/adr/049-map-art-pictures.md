# ADR-049: Map art pictures from the game

## Status
**Implemented** - 2026-12

## Context

About 400 trades in the feed sell a filled map, and more sell a named bundle,
which is a map art set (ADR-023). The feed gives a map art trade a type, a name
("Underville Dino-by Artist", "Shelf"), an amount and a price, but not what the
picture looks like, and a buyer mostly picks map art by its looks.

The game mod (ADR-045) already reports server shops from their trade window
(ADR-048). A filled map item holds its **map id** (`DataComponents.MAP_ID`);
the picture is the map's saved data, 128 × 128 **map colour indices**
(`MapItemSavedData.colors`, 16,384 bytes, each `base colour × 4 + shade`),
which the client keeps per map id (`level.getMapData(id)`) for the session.

But the client only has what the server sent it, and the protocol has no way to
ask for a map. A vanilla (or Paper) server sends a map's picture in exactly two
cases:

- the map is in the player's **own inventory**, or
- it hangs in an **item frame near the player**.

A merchant's offers are not an inventory, so a trade window shows no pictures
(the Show My Maps mod needs a plugin on the server for that; PeacefulVanilla
runs none). But map art shops hang their art in item frames around the
shopkeeper, players carry what they bought, and **copies of a map share its
id**. A player walking through the shopping districts is sent many pictures;
they are gone when the session ends.

## Decision

The mod keeps every map art picture the server sends, tells the player when it
found new ones, and lets them look at each one and add it to the website, one
at a time. Any picture can be added; linking it to a listed shop's map trade is
optional and makes it show with that trade too (section 8).

### 1. The mod collects pictures

Once a second, on the trade server, the mod looks at the filled maps the client
can see: the player's inventory (offhand included), the item frames and glow
frames among the loaded entities, and the offers of an open trade window. For
each map id whose saved data the client has, it takes the picture when:

- the map is **locked** (made in a cartography table, as map art is), or
- a trade window offers it,

and the picture isn't all transparent (indices 0–3). The player's own
exploration maps (unlocked, and changing as they walk) and unlocked wall maps
are left out.

A picture is kept by the SHA-256 of its 16,384 indices, so copies and a map
seen again are one entry. With it the mod remembers its map ids, the item's
custom name, the bundle that held it (name and slot) when a trade window showed
one, where it was **seen** (frame: the frame's block; inventory or trade
window: the player's block; the world) and when it was first and last seen.

The cache lives on disk per server (`config/pvctrades/map-art/<server>/`): an
index (JSON) and one file per picture (the indices, deflated: 2–10 kB for most
art). At most 5,000 pictures; past that, the oldest that are neither linked
nor sent go first. Nothing leaves the computer unless the player adds it.

### 2. A notice tells the player

When pictures the cache didn't have come in, the mod waits 5 seconds for more
(a wall of frames arrives at once) and says it once in the chat, at most every
30 seconds:

> [PVC Trades] 6 new map art pictures, 4 for sale here and not on the website yet. **[View]**

(with the mod's usual green prefix, as its other chat messages.)

"For sale here" counts the new pictures linked to a trade (section 4); "not on
the website yet" leaves out what the website shows already (section 6).
**[View]** runs `/pvctrades maps`, which opens the gallery; the command works
without the notice too. The notice has a setting (on by default) in the mod's
settings screen.

### 3. The gallery screen

`/pvctrades maps` opens a screen with the collected pictures:

- **Left**, a grid of thumbnails (64 px, drawn from a `DynamicTexture` made
  from the indices with the game's own palette, only for the thumbnails in
  view), newest first, with a filter: **For sale** (linked, the default),
  **New** (since the gallery last opened) and **All**. A thumbnail's corner
  says its state: new, on the website ✔, sent for review ⏳.
- **Right**, the selected picture at 256 px, its name (or "Unnamed map"), where
  and when it was seen ("item frame at −56 66 57, 3 minutes ago"), its link
  ("3d maps (Ann): Shelf for 1 Diamond Block, Deal −12 %", from the shop
  deals), and its buttons:
  - **Add to PVC Trades**: sends this one picture (section 5); then "Added ✔"
    or "Sent for review ✔". Off when it isn't linked, is on the website
    already, or while not synced.
  - **Link to…**: a list of the map and bundle trades of the listed shops
    within 32 blocks of where it was seen (a bundle with each of its slots),
    to link a picture by hand or change a wrong link.
  - **Forget**: removes it from the cache (and from later notices).

The trade window of a listed shop that offers map art gets a **Map art (3 of
5)** button: the offers whose pictures the cache has, of all its map offers.
It opens the gallery with that shop's pictures; its tooltip says that the
rest show up once the player walks past their item frames. A listed shop never
gets the shop report's button (ADR-048), so a window has one or the other.

### 4. Linking a picture to a shop's trade

A picture can be added only when it is linked to a listed shop (the shop deals,
ADR-046) and an item that shop sells: a filled map, or a slot of a bundle. The
mod links it itself when:

1. **A trade window offered it**: an offer's result is the map, or a bundle
   holding it, at a listed shop (within a block, two in height, of the
   shopkeeper). The link is exact.
2. **Its name matches**: its custom name equals the name of a filled map that
   a listed shop within 16 blocks of where it was seen sells. With several
   such shops, the nearest.

Otherwise it stays unlinked until the player links it (**Link to…**) or opens
that shop's trade window. Unnamed framed maps, and art sold only in bundles,
mostly need one of those.

For section 4.2 the shop deals give each offer the feed's own `type` and
`name` beside the app's `item` (`offers[].type`, `offers[].name`), so the mod
compares names as the feed writes them. Version 1 readers ignore fields they
don't know (docs/shop-deals.md), so this is no new version. A shop with no
tradable offer isn't in the shop deals, so its art can't be linked until it is
in stock again.

### 5. `POST /map-art` of the sync Worker, one picture each

```json
{
  "x": -56, "y": 66, "z": 55, "world": "overworld",
  "item": { "type": "FILLED_MAP", "name": "Shelf" },
  "map": { "id": 4711, "colors": "<base64 of the deflated colour indices>" }
}
```

- `x`, `y`, `z`, `world`: the **listed shop's** place as the shop deals give
  it, so the website matches the feed exactly.
- `item`: what the shop sells, as the feed writes it: `FILLED_MAP` or a bundle
  of any colour (`BUNDLE`, `RED_BUNDLE`, …: the feed lists coloured bundles of
  map art too) and the custom name (empty for none). A bundle's picture adds
  `"part"`, its slot (0–63), and `"parts"`, how many maps the bundle holds.
- `map.id`: the map id; `map.colors`: base64 of the 16,384 colour indices
  compressed with raw deflate (`Deflater(…, true)` in Java; any level, only the
  inflated indices count). The Worker
  inflates it (`DecompressionStream('deflate-raw')`, stopping after 16,385
  bytes) and refuses it unless it is exactly 16,384 bytes, every index below
  the palette's size, and not all transparent.
- The body may be up to 32 kB (an incompressible picture is ~22 kB in base64),
  this route only; the rest of the sync Worker keeps its 16 kB.

Same rules as `POST /shops` (ADR-048): a mod's token (403 `mod-only` for a
browser's), 400 `invalid`, 204 published, 202 `{ "status": "pending" }` for an
account not in `TRUSTED_SHOP_REPORTERS`. One by one is more requests than a
shop at once, so this route has its own limiter, 30 a minute per account and
per network, an IPv4 address or an IPv6 /64 (`MAP_ART_LIMITER`); the mod sends a picture when asked and
says "wait a minute" on 429.

Indices, not a PNG: they are what the game holds, so the Worker can check them
exactly, copies hash alike whoever sends them, and dithered art compresses
better than as RGB.

### 6. Stored in the history database, served by the history Worker

The sync Worker binds the history Worker's D1 database (`HISTORY_DB`,
`workers/sync/map-art-reports.ts`), and migration 0006 adds:

| Table | Row |
|-------|-----|
| `map_picture` | `hash` (SHA-256 of the 16,384 indices, hex), `colors` (the deflated bytes as sent, base64), `first_seen` |
| `map_art` | one per published picture of an item: place, world, item type and name, `part` (a bundle's slot, 0 for a filled map), `parts` (0 for a filled map), picture hash, map id, the account that last reported it, `reported_at` |
| `map_art_pending` | the same, per account, for accounts not trusted |

A filled map's name keeps up to 16 pictures (one shop may sell several maps
under one name, the parts of a large piece; the oldest goes past 16); a bundle's
slot keeps one, replaced by a newer report, and a smaller bundle loses the
slots past its size. A repeat only renews `reported_at`. Pictures of an
untrusted account wait in `map_art_pending`: never served, at most 500 (the
newest stay), dropped after 30 days, and published with the next report once
its account is trusted (as ADR-048). Everything one report changes is one D1
batch. The history Worker's daily retention run (03:40 UTC) drops published
pictures nobody reported for 180 days, old pending ones, and pictures no row
uses. Map art is a few thousand rows and some tens of MB, well inside D1's
free 5 GB and 100k writes a day.

- `GET /map-art`: the index (docs/map-art.md), `{ "v": 1, "shops": [{ x, y,
  z, world, items: [{ type, name, pictures: [hash] }] }] }` (a filled map's
  pictures newest first, a bundle's one per slot with `null` for a slot nobody
  sent), published rows only, with an ETag and `max-age=900` (edge-cached,
  ADR-040). The mod reads it too, to mark what is on the website already.
- `GET /map-art/<hash>`: the picture as raw deflate, as the mod sent it
  (`application/octet-stream`), `Cache-Control: public, max-age=31536000,
  immutable`: a picture never changes under its hash, so each is fetched once.
  The page inflates it and checks it hashes to its URL.

### 7. Drawn by the page

The pictures load on demand (ADR-021); the initial bundle only holds the
rows' check (`map-art/map-art-marks.ts`, a function the lazy code replaces):

- After the first data load the history updates (`app/history-lazy.ts`,
  `map-art/map-art-rows.ts`) load the index once and give each map art row a
  subtle picture icon after its name (2026-12): it opens the picture large in
  the Map Art viewer (a bundle's maps in its order, each as the larger
  picture it is part of), or is greyed on a filled map nobody sent yet. A
  bundle gets it when it is known to hold maps (section 13), else none (it
  may hold anything). The icon is
  drawn in CSS and its click goes to `mapArtMarks.open`, so the initial
  bundle gains little; the info button is back to lore and enchantments only
  (the trade details still show map art when opened).
- `map-art/map-art-index.ts` (pure) validates the index and matches it to the
  feed's trades by place, world, result type and name; `map-art/map-art-client.ts`
  loads the index and each picture once (again after a failure). A row whose
  item is no longer in the feed is ignored.
- `contracts/map-colors.ts` (pure, shared with the sync Worker's checks): the
  game's map palette, packed index → RGBA (the base colours times the shades
  180, 220, 255 and 135, index 0–3 transparent), taken from `MapColor` of
  Minecraft 1.21. It changes with Minecraft versions that add map colours: a
  palette step in the mod's minecraft-update skill, and an index above the
  page's palette drawn transparent, keep the two in step.
- The trade details dialog (`map-art/map-art-view.ts`) draws the pictures of
  what you get on `<canvas>`es at 2× with `image-rendering: pixelated`, under
  "What it looks like, seen in the game"; a bundle's maps as a grid in slot
  order (the arrangement on a wall is unknown), a missing slot as an empty
  square; a name with several pictures says you get one of these. The help's
  info icon item says where the pictures come from. Thumbnails in the table and
  the Map Art lens are a later step: they would fetch many pictures at once.

The picture is drawn from bytes the page fetched (`connect-src` already has
the history Worker), so the CSP needs no new `img-src`.

### 8. Linking is optional: the Map Art gallery

Map art is worth seeing even where nobody sells it (a wall at spawn, a base),
and linking needed the shop deals' feed names, which a picture seen far from a
shop never matches. So any collected picture can be added (2026-12):

- `POST /map-art` takes the link fields (`x`, `y`, `z`, `world`, `item`,
  `part`/`parts`) all or none, and always `name` (the map's own custom name)
  and `seen` (where the player saw it); a picture without a link must have
  `seen`. A body from before (linked, without `name` and `seen`) stays valid.
- Every picture goes into `map_gallery` (migration 0007): one row per picture,
  its name (a picture without its own takes the name of the filled map it is
  linked to), where it was last seen and who sent it, pending like the rest
  until its account is trusted. A trusted report publishes it and keeps an
  earlier name or place when it has none; an untrusted one only changes a
  picture that isn't published, so it can't rename or move one. Retention
  drops published rows after 180 days without a report, pending ones after 30.
- `GET /map-art` adds `gallery`: every published picture, newest first, with
  `hash`, `name`, `seen` and `at` (docs/map-art.md). Readers of the earlier
  index ignore it. `GET /map-art/<hash>` serves gallery pictures too.
- A picture sent on its own and linked later is sent again with its link; the
  Worker adds it to the shop's item and keeps where it was seen.
- **The page:** a Map Art button in the header (with the market's, after
  Flips) opens the gallery (`map-art/map-art-gallery.ts`, a tall list dialog):
  a row per picture, the picture leading at the game's 128 px (96 on a phone),
  its name over where and when it was seen, and for one a shop sells, its trade
  line and shop with a pin that shows the shop on the map. All / For sale
  filter it. Pictures are drawn as their rows scroll into view. The button is
  disabled until the history updates load (`map-art/map-art-rows.ts`), so the
  initial bundle carries none of it; without `historyUrl` it stays disabled.
- **The mod:** Add to PVC Trades needs only a pairing; the gallery opens on
  All; a picture sent on its own that is linked later offers "Add link to PVC
  Trades"; a picture in the index's `gallery` shows as on the website.

The seen place is a player's word for where art hangs, which may be someone's
base: it is published like the picture, only from trusted accounts.

### 9. Larger pictures: maps side by side on a wall

Much map art is several maps that make one picture: a wall of 2 × 2 or 4 × 3
frames. Each map knows only its own 128 × 128 pixels, and the server never
sends where a map lies in the world (the map data packet holds its id, scale,
lock, markers and colours, no centre), so the tiles can't be put together from
the maps. The wall can: the mod sees every item frame's block, which way it
faces and how far the map in it is turned.

- **The mod** groups the frames holding locked maps by facing and plane and
  takes each 4-connected group of two or more as a **piece**: its bounding box
  as a grid, row by row from the top left as seen facing the wall, an empty
  frame as an empty cell, each map's turn in quarter turns clockwise. At most
  16 × 16.
- **`POST /map-art/piece`** lays out pictures sent before with `POST /map-art`:
  `{ name, seen, width, height, cells }`; 409 `missing-pictures` names the
  hashes to send first. It counts towards the same 30 a minute. A piece is
  known by the SHA-256 of its layout text (`mapArtPieceKeyText`), the same for
  whoever sends it. Migration 0008: `map_piece` and `map_piece_cell` (which
  keeps its pictures from retention). Trusted, pending and retention as the
  gallery (section 8); a published piece's pictures are served even when only
  an untrusted account sent them, as the trusted account vouched for the wall.
- **`GET /map-art`** adds `pieces` (docs/map-art.md).
- **The page:** the gallery shows a piece as one row with the whole picture
  (each map drawn in its place, turned as in its frame; at most 320 × 240 px)
  and "3 × 2 maps", and its maps aren't listed on their own. The trade details
  of a map or bundle that is part of a piece show the piece under its own
  pictures, as "Part of a larger picture".
- Maps that are never framed together (sold separately, kept in chests) stay
  separate: names ("1/4") and matching edges were left out as guesses.

### 11. Arranged by hand on the website

The mod finds most walls, but maps bought from a shop, a wall on a floor or
maps named "TL", "TR" are guessed wrong or not at all (2026-12). A trusted
player fixes them on the Map Art page:

- **Arrange** (shown only in a browser paired with Sync) turns on picking:
  each photo gets a pick circle, and the viewer offers Fix layout and Remove
  for a larger picture. Arrange…
  opens `#map-art-arrange-dialog` with the picked maps; one larger picture
  among them starts from its layout, the other maps waiting under the grid.
- **Drag and drop**, by pointer (mouse and touch alike): drop a map on a
  square (a map there swaps), back on "Not placed", or on the bin (left out of
  this picture). A click turns a placed map, or puts a waiting one on the
  first free square; Enter, Space and Delete do the same by keyboard. The grid
  keeps one free row and column around the maps, and is sized so the maps
  waiting and the bin stay in view. Position names (TL…BR, "1_0", "row 2
  col 1") lay the maps out to start.
- **Saving** sends `POST /map-art/piece` with the browser's own device token
  (a browser of a `TRUSTED_SHOP_REPORTERS` account; `seen` left out keeps the
  piece's place). A changed layout is a new key: the old piece is removed
  (`DELETE /map-art/piece/<key>`: `pending = 2`, kept 180 days, never served).
  A removed piece comes back only when laid out by hand again, never from a
  mod's report, so a wrong guess stays fixed. The page's loaded index
  changes at once; the edge-cached index follows within minutes.
- **A layout made by hand owns its maps** while it is shown (migration 0010,
  `map_piece.by_hand`): saving it takes every other shown piece with any of
  its maps off the website (the mod's guesses, an older layout); a mod's
  report of the same layout keeps the name and account given by hand and
  only adds its frame as a place; a mod's other layout with any of its maps
  is answered 204 but not stored, and its frame becomes a place of the
  hand-made one. Retention keeps it while its maps are kept. The mod needs no
  change: it keeps reporting what it sees.
- **A combined picture keeps its trades**: shops, prices and the Deal % are
  the maps' own; the viewer lists every trade that sells any of its maps.

### 10. Where it hangs: places, and the Map Art page

The gallery said where a picture was last seen, which could be a player's
pocket, and a picture that hangs at spawn and in three shops showed one place.
To answer "where can I see this?", every item frame a picture or piece hangs
in is kept (2026-12):

- **`seen.kind`** (`frame`, `inventory`, `trade`) in `POST /map-art`: only a
  frame's place is a place others can visit. A body without it stays valid and
  adds no place.
- **`POST /map-art/seen`** `{ pictures: [{ hash, seen }], pieces: [{ key, seen }] }`
  (1–32 places): the mod sends a frame's place for a picture or piece it sent
  before, when it sees it more than 8 blocks from the places it sent for it,
  at most once a minute. Unknown hashes and keys are ignored. Trusted, pending
  and the rate limit as `POST /map-art`. A picture's first frame (`POST
  /map-art` with `kind: frame`) and a piece's top-left frame (`POST
  /map-art/piece`) are places too.
- **`map_place`** (migration 0009): `(key, world, x, y, z)`, `key` a picture's
  hash or a piece's key. A trusted place replaces the one within 8 blocks of
  it (a frame moved along a wall); each key keeps its newest 10 published
  places. An untrusted place can't change a published one and waits, as the
  rest, until its account is trusted. Retention: 180 days for a published
  place, 30 for a pending one; a picture or piece with a place reported within
  180 days stays.
- **`GET /map-art`** adds `places` to `gallery[]` and `pieces[]` (newest first,
  with `at`); `seen` stays for readers of before. Every `at` in the index is
  the day only (the start of its UTC day): when a player stood at a frame is
  nobody's business to the minute. The database keeps the exact time, for the
  order and retention.
- **The Map Art page** replaces the gallery dialog. (Since ADR-058 it is the
  Map Art view: a tab under the search, in place of the trade table, that
  follows the search; All / For sale became All seen / In shops, then In shops / Also unsold.) The header's Map Art
  button opens a page at `#map-art` (Back returns to the trades, and the
  address opens it directly); it covers the trades, which stay as they were
  underneath (inert). Like a photo gallery it is about the pictures (2026-12):
  every picture or piece is a photo in justified rows, as wide as its shape
  (a wall stays wide), nothing cropped and no text; a picture a shop has in
  stock gets a faint cart button that adds the first such trade (since
  ADR-058 §2 a faint tag, to its trades in the Trades
  view: which trade the cart got was not shown). All / For
  sale filter it, Sort orders it (Newest found, Name, Last seen, First seen,
  Size in maps, Similar by colour (section 14); the index's `first`, a larger picture's earliest map; kept
  for next time, `map-art-sort.ts`), and S / M / L set the rows' height only (kept for next
  time); many pictures fit on one scrolling page (no paging). A click opens
  the photo full screen (`#map-art-dialog`, map-art-viewer.ts): the picture as
  large as it fits on a dark stage, ‹ › and the arrow keys through the photos
  shown, and a panel with its name, size and the day it was sent, **Seen at**
  (its newest 3 places with the day each was last seen, the rest behind Show
  more; each shows on the map, titled with the picture's name; the last seen
  place when it has no frame place), and **For sale** (every trade that sells
  it, tradable first, with the shop and + Cart). It is lazy
  like the gallery was (`map-art/map-art-page.ts`, opened by the history
  chunk), so the initial bundle only gains `openShop`'s optional title.
- **It shows at once and fills in** (2026-12). With 2,800 pictures the view
  said "Loading map art…" while its index loaded (270 kB), then built every
  photo at once: on a phone (CPU slowed 4×) 2.3 s of text, then a freeze of
  most of a second laying out over a thousand photos. Now placeholder photos
  shimmer in the gallery's own rows while the index loads
  (`loadingTemplate`, `role="status"`); the photos are drawn a batch of 120
  at a time, the next when the end of what is drawn comes within 1,500 px of
  the view (`map-art-batches-view.ts`, lit adding to what it drew; what is
  never scrolled to is never built, and tabbing or Back to a deep place draws
  the batches on the way); each photo shimmers until its picture arrives
  (`data-shown`) and the picture fades in. The sweep moves by `transform`,
  so the compositor runs it, and reduced motion leaves a plain tint. On that
  phone the photos show 0.8 s after the click, without a long freeze;
  pictures still load one request each as they near the view.

### 12. Staying within D1's free reads

D1's free plan reads 5 million rows a day. On the first evening of the mod
collecting on its own (2026-12) one query read 121 million: keeping each
picture's newest 10 places counted, for every place, the places of its
picture, on every report. The history Worker then answered 503 to every
picture the edge didn't hold until midnight UTC; the mod kept what it found
and sent it the next morning. Since then:

- Places are trimmed per key reported (`workers/history/map-place-trim.ts`),
  each through the primary key's index.
- A linked picture tidies only its own item (a bundle's slot keeps its
  newest picture, a filled map's name its newest 16), through `map_art`'s
  primary key. Tidying every item on every report read about 650 rows a
  picture, over half of a busy day's reads (2026-12-12: 1.4 of 2.6
  million); orphaned piece cells are only swept where pieces are deleted.
- `map_art (hash)` is indexed (migration 0011), so serving a picture reads a
  few rows; a picture is then edge-cached for a year.
- The index is edge-cached 15 minutes (`max-age=900`): each rebuild reads
  every published picture, piece and place (about 4,000 rows at 300
  pictures), so it is the cost that grows with the collection. A layout made
  by hand shows at once on the page that made it; the mod reads the index
  every 5 minutes and gets the cached copy. Since ADR-055 the index is built
  on write: a GET reads a stored copy (1–4 rows), and a changed index is
  rebuilt at most every 5 minutes for all data centres together.
- Check the reads per query with Cloudflare's GraphQL
  `d1QueriesAdaptiveGroups` (`sum { rowsRead }` by `dimensions { query }`).
  Workers Paid (5 USD a month, 25 billion rows a month) lifts the limit.

### 13. Bundles of map art

The feed lists 136 bundles (2026-12), most of them sets of map art ("Long
Cat", "Honey Bees"), but says nothing of what they hold. A trade window does,
yet the first collection held no bundle link: the user walked past display
walls and never opened one, and maps in a trade window come without their
pixels (only a map in a frame or the inventory gets them; a copy shares its
map id, so a bundle's maps are mostly known from the shop's wall). So:

- **The mod reports the bundles a listed shop's trade window offers**
  (`POST /map-art/bundles`: the shop's place, and per bundle its type, name
  and how many filled maps it holds), once per shop and session unless they
  change, into `map_bundle` (migration 0012; pending and promoted like the
  gallery). A trusted report also drops the pictures of slots the bundle no
  longer has. The index lists such a bundle with its slots, `null` until
  pictures come, so its row gets a greyed icon: map art, nobody sent it yet.
  The mod also says in chat what map art a trade window holds.
- **The page matches a bundle by name** when nobody sent its slots: the
  pictures and larger pictures of the same name (case and spaces aside) that
  hang within 16 blocks of its shop, as the mod links a single map by name.
  The page does it, not the mod, because the index already holds everyone's
  pictures and where they hang: it works for bundles nobody opened, without a
  new mod. Its details say the bundle likely holds them; their order is
  unknown. A filled map is never matched this way here (the mod does).

### 14. Sorted by Similar: colour signatures

Players asked for like pictures side by side (2026-12): the stockings
together, the aerial maps together, the signs of one route together. Names
can't do it (most map art is unnamed or named "A1"), so the order is by
looks. A benchmark on the server's 2,501 pictures (1,121 photos) chose the
method: 29 groups a person would put together (a shop's series of signs,
cards or skins, copies of one artwork) and 321 larger pictures (their maps
belong together), split in halves by group, scored by mean average
precision on the held-out half:

| Method | Groups | Maps of one picture |
|--------|--------|--------|
| Palette colours of the blurred picture + of each quarter (chosen) | 0.70 | 0.47 |
| Palette colours of the blurred picture | 0.68 | 0.50 |
| Average colour of a 3 ? 3 grid | 0.58 | 0.09 |
| Colour layout (4 ? 4, 8 ? 8 Lab) | 0.58 | 0.08 |
| Edge orientations | 0.51 | 0.04 |
| Perceptual hashes (dHash, pHash) | 0.48 | 0.01 |

Averages fail because unlike pictures share them (a yellow "L" and a green
stripe); colour distributions beat layout and edges, and blurring first (4 ?
4 blocks, then the nearest palette colour) makes dithering count as the
colour it shows. Weights learned per split did no better than the plain sum.

- **The signature** (`map-art/map-art-signature.ts`, ~114 bytes as base64
  of bytes): the blurred picture's 32 most common palette colours, and each
  quarter's 8, as (colour index, share of 255) pairs. Larger pictures need
  none: the page adds up their maps' colours, each quarter of a map in the
  quarter of the picture it lies in, as turned on the wall.
- **Computed by the hourly snapshot job** (`scripts/history/map-signatures.ts`),
  not the sync Worker: Node has no 10 ms CPU limit (~1.5 ms a picture), and
  the same step signs the pictures stored before (migration 0013:
  `map_picture.signature`, NULL until signed, '' for colours that aren't a
  picture; a partial index makes the job read only the unsigned). A new
  picture is signed within the hour; until then the Similar order puts it
  last.
- **`GET /map-art/signatures`** of the history Worker: `{ v: 1, signatures:
  { <hash>: <signature> } }` for the published pictures (the gallery's and
  shown larger pictures' maps), edge-cached an hour (`max-age=3600`). The
  page loads it only when the photos are sorted by Similar (~560 kB, once
  per page), so the index stays as it was. Since the photos are always in
  this order (below) the view loads it alongside the index (435 kB,
  2026-12) and draws the photos once both are in.
- **Sort orders** (2026-12): the bar offers a compact segmented control
  (**Colour · Last added · Size**, `Added` on a phone; kept in
  `shop-trades-map-art-sort`), defaulting to **Colour** (newest first until
  the colours are in, or when they fail, told once). **Last added** orders
  newest found first; **Size** orders largest walls first (grid area in maps,
  then filled map count, then newest added). Both are flat (no group dividers
  or group drag-and-drop), while near-copy stacks still apply.
- **Colour group ordering** (2026-12): rather than leaving colour groups in
  whatever order the nearest-neighbour path happened to visit them from the
  newest photo, each group's top 16 blurred colours (with normalised shares)
  are compared with a CIELAB RBF kernel ($\sigma = 35$). A plain 1D projection
  onto the first eigenvector collapsed orthogonal colours (e.g. black-and-white
  or yellow-on-black wedged between green/blue aerial map groups), so the first
  eigenvector only picks a deterministic start anchor (its lightest extreme)
  and `shortPath` (nearest-neighbour + 2-opt) orders the groups by their full
  Hilbert-space kernel distances $\sqrt{K_{ii} + K_{jj} - 2K_{ij}}$, with
  unsigned photos last.
- **The order** (`map-art-similarity.ts`, `map-art-seriation.ts`): photos
  differ by the Hellinger distance of their blurred colours plus a quarter of
  that of their quarters'. A nearest-neighbour path from the newest photo,
  shortened by 2-opt over each photo's 10 nearest others, keeps groups
  together as well as clustering with optimal leaf order did in the benchmark
  (83 % of photos next to one of their group), in ~0.3 s for 1,121 photos;
  the order is kept while the photos stay the same. Fixed in 2026-12
  (ADR-053 found it): the 2-opt step only tried stretches that start after
  an item and end at one of its nearest others, nearer than the item that
  follows it, and the nearest-neighbour path has already visited all of
  those, so it never shortened anything. It now also tries stretches that
  end before an item and start at one of its nearest others, which is what
  shortens a nearest-neighbour path (5 to 18 % shorter on scattered test
  points). The Similar order changes with it: a like photo the path left
  for later can now come back beside its kind, and the groups are cut from
  the shorter path.
- **Groups start a new line**: the path is cut where it jumps far, at steps
  longer than both Otsu's threshold (the best split of the steps into short
  and long) and the 60 % shortest steps (on the server's pictures the
  stockings, aerial maps, Llama Iceways signs and tarot cards each stay on
  one line; at the median they split). A run of fewer than 3 photos goes with
  the runs like it around it as one mixed group, so no line holds a lone
  photo; each group is its own list of justified rows, under a hairline
  that fades out at both ends with a pill: the group's main colours as dots
  and its count.

### 15. Groups made by hand, and learning from them

Colours alone split some series (skins, chess pieces) and lump unlike
pictures (a large mixed block of white pictures), so trusted players correct
the groups on the page (2026-12), shared by everyone like the larger
pictures arranged by hand (section 11):

- **In Arrange mode, sorted by Similar**: drag photos (the picked ones, or
  the one under the pointer; on touch after a long press, so the page still
  scrolls) onto another group, onto **New group** or onto **Back to
  automatic** in the bar; the same by keyboard with the pick circles, a
  group's **Move here** and the bar's buttons. Dropping on an automatic
  group makes it a group made by hand, with the photos it had. **Ungroup**
  on a hand-made group's line gives its photos back to the colours. No
  picture is ever deleted: the photos nobody grouped (the unsorted ones) are
  always grouped automatically, and every change can be undone.
- **Inline**: a group made by hand stands where its first photo would be in
  the Similar order, so the page stays in order of looks; its line says "by
  hand". Groups have no names.
- **Stored by map** (migration 0014: `map_group`, `map_group_member`), not by
  photo: a larger picture laid out again keeps its group, and a photo is in
  the group most of its maps are in. The sync Worker writes
  (`POST /map-art/groups` `{ maps, to }`, without `to` back to automatic;
  `DELETE /map-art/groups/<id>`), only for a trusted account; the browser
  picks a new group's id. The history Worker serves `GET /map-art/groups`
  (edge-cached 5 minutes); the page that changed them shows it at once.
- **Learning**: every change is appended to `map_group_log` (when, who,
  which map, from which group to which, move or ungroup) and never deleted.
  Together with the signatures it is ground truth: the groups made by hand
  become the benchmark's groups (section 14), and moves out of an automatic
  group mark pairs that should differ, to tune the distance's weights and
  the cut later. Retention drops a map's membership when its picture goes,
  never the log.

### 16. Trusted accounts are moderators: rolling one back (2026-12)

The trust is the shop reports' (ADR-048 section 5): a trusted account is a
moderator, not proof of a real game, and a stolen token is the same as a
moderator gone bad. Here it can publish pictures (linked to shops or in the
gallery), places and bundles, arrange and remove larger pictures, group
maps and stack photos (section 17). Every row keeps the account that last reported or changed it
(`account`), and `map_group_log` and `map_stack_log` keep every group and stack change.

**Rolling back an account's map art**: untrust it first (ADR-048 section 5,
step 1), or its next report publishes again. Then
`npx tsx scripts/unpublish-map-art.ts <account id>` lists how many rows of
each table it last reported, and `--apply` runs this as one D1 batch (safe to
run twice; `scripts/history/unpublish-map-art.ts`, tested on the migrations):

```sql
DELETE FROM map_art WHERE account = ?1;
DELETE FROM map_art_pending WHERE account = ?1;
DELETE FROM map_gallery WHERE account = ?1;
DELETE FROM map_bundle WHERE account = ?1;
DELETE FROM map_place WHERE account = ?1;
-- the pieces it removed by hand are shown again; who reported them first is not kept
UPDATE map_piece SET pending = 0, account = '' WHERE account = ?1 AND pending = 2;
DELETE FROM map_piece_cell WHERE key IN (SELECT key FROM map_piece WHERE account = ?1);
DELETE FROM map_piece WHERE account = ?1;
DELETE FROM map_group_member WHERE account = ?1;
DELETE FROM map_group WHERE account = ?1 AND id NOT IN (SELECT group_id FROM map_group_member);
DELETE FROM map_stack_member WHERE account = ?1;
```

The same runs by hand with `npx wrangler d1 execute pvc-history --remote
--command "…"` (the account id in place of `?1`). Limits: a row someone else
reported first and the account renewed goes too (the next report of it
brings it back); pieces its layouts replaced (section 11) stay hidden until a
trusted player lays them out again; pictures no row uses go with the daily
retention run. The index is edge-cached for 15 minutes. If a rollback was a
mistake, D1 Time Travel restores the database to any minute of the last 7
days (`npx wrangler d1 time-travel restore pvc-history --timestamp=…`).

### 17. Near copies stacked (2026-12)

Players make the same picture again (a map of an area redrawn, a marker
moved, a copy signed "PIRATE COPY"), and the page showed each as a photo of
its own: three walls of one aerial map stood side by side. Photos that show
the same picture but for a few pixels now **stack** as one photo, the
original (the oldest) in front, two card edges behind it and **×N** on it.

- **Pixel by pixel, not by colour counts**: a histogram keeps no shapes, so
  two different pictures of the same colours would stack. Two maps differ by
  the pixels whose **base colour** differs (a map colour index is a base
  colour × 4 plus one of four shades; transparent pixels are all alike), and
  a quarter for each pixel only **shaded** otherwise: a map of an area made
  again shades its blocks again by height, so counting every index kept
  recaptured aerial maps apart (one cell of the three-wall ring town
  differed in 1.8 % of its indices, 0.46 % weighted), while ignoring shades
  would stack any two pictures drawn in shades of one colour. On the
  server's 2,892 maps no two were equal (an equal picture is the same hash);
  the weighting stacks 85 pairs within 1 % instead of 73, losing none.
- **No shifts, no template matching**: OpenCV template matching (each map's
  middle searched within ±8 pixels of the other) found no copy that only
  matches shifted, apart from near-blank maps: maps hang on the game's
  128-pixel grid, so a copy is always aligned. Its score mostly added
  look-alikes (terminals with other lights, dominoes, signs); what it did
  find (recaptured aerials, a copy with scan lines) the base colours find
  too.
- **Found by the hourly snapshot job** (`scripts/history/map-twins.ts`), after
  signing: each map not compared yet (`map_picture.twinned`, migration 0017)
  is compared with the **40 maps most like it by colour signature**
  (`nearestPhotos()`, section 14). On the server's maps every pair within
  1 % was among the 4 nearest, every pair within 5 % among the 40, so the
  shortlist finds them all for ~40 comparisons instead of ~2,900. Pairs up
  to 5 % are kept in `map_twin` (a, b, pixels). An hour without new pictures
  reads one row; one with new pictures reads every signature once plus the
  colours of their shortlists; the first run compares all ~2,900 maps at
  once (about 10 s). A new map stacks within the hour, as its signature
  does: comparing at report time would read every signature per report.
  The page gets them with the signatures
  (`GET /map-art/signatures` `twins`, ~600 pairs): no new request. The
  Worker reads every pair (one row each) and keeps those whose maps it
  serves a signature for. (Its first version checked each pair against the
  published pictures in SQL, `a IN published` over a `WITH` table: SQLite
  read that table again per pair, 8.4 million rows a run, and two runs used
  the account's whole free day on 2026-12-23. Check a new query's rows read
  with `wrangler d1 insights` before it serves the page.)
- **Stacked by the page, by photo** (`map-art-stacks.ts`): two photos of one
  shape, the same squares empty and each map turned alike differ by their
  maps' pixels over all their pixels, so a wall with one map a bit more
  changed still stacks. **1 %** of the photo: every recaptured aerial map
  and signed copy on the server, and also some signs one letter apart (a
  letter is 0.3 to 0.5 %): no threshold tells those apart, a trusted player
  does. A stack only takes a photo within 1 % of **every** photo in it
  (complete linkage), so a run of signs, each a letter from the next, doesn't
  become one stack. Stacks form before the order and the groups, in every
  order; a stack sorts and groups as its front photo.
- **The viewer** steps through a stack's copies (‹ › at the stage's foot, or
  ↑ ↓; ← → still go through the photos), each with its own places and sales,
  and **Mark differences** paints the pixels that look different (any
  shade) in the map marker colour, the rest dimmed: a copy against the
  original, the original against every copy.
- **Fixed by hand** in Arrange, shared like the groups (section 15):
  **Unstack** on a stack sets each of its photos apart, **Stack** in the bar
  stacks the picked photos (with the copies behind them), and **Automatic**
  gives a photo stacked or set apart by hand back to the near copies.
  Stored by photo (a picture's hash, a larger picture's key) in
  `map_stack_member`, as a stack id or `apart`; the sync Worker writes
  (`POST /map-art/stacks` `{ photos, to }`, without `to` back to automatic),
  the history Worker serves them with the groups (`GET /map-art/groups`
  `stacks`). Every change goes to `map_stack_log` for good: the stacks made
  and taken apart by hand are the ground truth to tune the threshold, or
  weigh where pixels differ, later.

## Alternatives

- **Pictures from the feed or the map server**: neither has them. squaremap
  draws terrain, not map items.
- **A server plugin** (Show My Maps' Paper half, `merchant-trades`): it would
  send every offer's picture, but it is not our server.
- **Sending every collected picture automatically**: more coverage, but a
  player's own art (a base's wall) would leave the computer unasked, and a
  picture without a shop's trade has nowhere to go on the website.
- **One button per trade window** (an earlier draft): only the maps whose
  pictures the client has at that moment, and the player never sees what is
  sent. The cache keeps what the player passed on the way, and the gallery
  shows it before it is sent.
- **A mixin on the map data packet**: sees every picture the moment it
  arrives, but not which item frame or item it belongs to, so no name and no
  place to link it; scanning what the client shows has both.
- **Linking by price as well** (the whole trade): a price change would orphan
  the picture, and the name links from item frames have no price.
- **A PNG from the mod**: the page could show it with `<img>`, but the Worker
  could not check it is a map, copies would not deduplicate, and dithered art
  is bigger as RGB.
- **KV or the ShopReports object for storage**: KV allows 1,000 writes a day
  and is eventually consistent; the object has no edge cache, so every view
  would wake it. D1 is where the read-only history API already lives.
- **Similar order from names or a learned model**: names are missing or
  "A1"; CLIP-like embeddings would order by meaning, but no model runs in a
  Worker or the page, and an offline step would need a GPU job (section 14).
- **Signatures in the index**: they would more than triple it (~560 kB on
  237 kB) on every load of the Map Art page and the mod's 5-minute reads,
  for an order few choose.
- **Anyone may publish**: map art is user content, and a picture is easy to
  abuse; it follows the shop reports' trusted accounts instead.
- **Near copies by colour signature** (section 17): the signatures are
  already there, but they keep no shapes, and many different pictures share
  their colours; they only shortlist the maps to compare pixel by pixel.
- **Near copies found by the page**: it would have to load every picture
  (~2,900 requests) to compare pixels; the job has them in D1 already.
- **Only equal pictures stacked**: no two maps on the server are equal (an
  equal picture is the same hash), so nothing would stack.

## Consequences

- Map art gets its looks for the shops trusted players walked past; others
  keep their name only. The notice and the gallery's counts tell the player
  what is missing and what they can add.
- A wrong link (a name two pieces share) shows the wrong picture until the
  player relinks and sends it again, or the owner deletes the row.
- With pictures known, map art listings that ADR-045 keeps apart (they may
  differ) could later be merged when their pictures are equal.
- The shop deals gain `offers[].type` and `offers[].name`.
- The sync Worker binds the history D1 database next to the shops Worker's KV
  (ADR-048) and a second rate limiter (namespace 1004). The deploy workflow
  writes the `HISTORY_DATABASE_ID` variable into both `wrangler.toml`s, and
  leaves the sync Worker's binding out without it (`POST /map-art` answers
  503). Both Workers deploy in parallel: until the history job has applied
  migration 0006, `POST /map-art` fails (500) and the player tries again. The
  dev server and tests use `tests/helpers/d1-stub.ts` (the sync stub's
  `historyDatabase`).
- The D1 binding types moved to `workers/history/d1.ts`, shared by both
  Workers.
- The mod keeps up to ~50 MB per server on disk and draws thumbnails from
  textures it frees when the gallery closes.
- The protocol is in `docs/sync-protocol.md` (`POST /map-art`, with an example
  the tests validate) and `docs/map-art.md` (the picture format and the read
  side, with an example index); the mod's tests read the same examples.
