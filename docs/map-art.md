# Map art pictures, version 1

What map art looks like, reported from the game by the PVC Trades game mod
(minecraft-works/pvc-trades-mod) and shown by the website: every picture in
its Map Art gallery, and the ones linked to a shop's item next to the trades
that sell it. Why it works this way: [ADR-049](adr/049-map-art-pictures.md).
The mod sends pictures with `POST /map-art` of the sync Worker
([sync-protocol.md](sync-protocol.md); the bodies' schemas are
`src/contracts/map-art-reports.ts`, as JSON Schema `docs/contracts/map-art-*.schema.json`,
[ADR-051](adr/051-contracts.md)); the history Worker serves them.

**Compatibility:** a reader of version 1 (`"v": 1`) must ignore fields it
doesn't know. A change it can't ignore gets a new version.

## A picture

A map is 128 × 128 **map colour indices**, row by row from the top left
(`MapItemSavedData.colors` in the game): 16,384 bytes, each
`base colour × 4 + shade`. Base colour 0 is transparent; the others are the
game's `MapColor`s (1–61 in Minecraft 1.21: indices up to 247). The shades
multiply each channel of the base colour by 180, 220, 255 and 135 (shade 0–3)
and divide by 255. The website's table is `src/contracts/map-colors.ts`.

A picture is known by the SHA-256 of its 16,384 indices, in lowercase hex.
Copies of a map, whoever sends them, have one hash.

On the wire a picture is **raw deflate** (RFC 1951, no zlib header:
`new Deflater(level, true)` in Java, `deflate-raw` in browsers) of the 16,384
indices: in `POST /map-art` as base64, from `GET /map-art/<hash>` as the bytes.
Any compressor and level will do: only the inflated indices count, so two
encodings of one picture are the same picture.

## Requests

From the history Worker (`historyUrl` of `public/config.json`,
`https://pvc-history.minecraft-works.workers.dev/`):

| Request | Answer |
|---------|--------|
| `GET /map-art` | The index below. `ETag`, `Cache-Control: public, max-age=900, stale-while-revalidate=3600`: send `If-None-Match`, a 304 is the usual answer |
| `GET /map-art/<hash>` | The picture, raw deflate (`application/octet-stream`), `Cache-Control: public, max-age=31536000, immutable`: a hash never changes its picture. 404 for a hash nobody published |
| `GET /map-art/groups` | `{ "v": 1, "groups": { "<id>": ["<hash>"] }, "stacks": { "<id>": ["<hash or key>"] } }`: the groups trusted players made by hand for the website's Similar order, each with its maps (a photo is in the group most of its maps are in), and the stacks of near copies they made by hand, each with its photos (a picture's hash or a larger picture's key; the stack `apart` holds the photos set apart), `Cache-Control: public, max-age=300, stale-while-revalidate=60`, `ETag` |
| `GET /map-art/signatures` | `{ "v": 1, "signatures": { "<hash>": "<signature>" }, "twins": [["<hash>", "<hash>", <pixels>]] }`: the colour signature of every published picture signed so far, and the near copies among them (see below), `Cache-Control: public, max-age=3600, stale-while-revalidate=86400`, `ETag` |

## Index

[Example](map-art/example-index.json), validated by
`src/contracts/contract-examples.test.ts` against the schema
(`src/contracts/map-art-index.ts`; as JSON Schema:
[`contracts/map-art-index.schema.json`](contracts/map-art-index.schema.json)).

| Field | Value |
|-------|-------|
| `v` | `1` |
| `shops` | One per shop with pictures |
| `shops[].x`, `y`, `z`, `world` | The shop's place as the shop feed and the shop deals give it; `world` is `overworld`, `the_nether` or `the_end` |
| `shops[].items` | The map art the shop sells that has pictures, and the bundles of maps a trade window showed (`POST /map-art/bundles`), with or without pictures |
| `items[].type` | `FILLED_MAP`, or a bundle of any colour (`BUNDLE`, `RED_BUNDLE`, …) |
| `items[].name` | Its custom name as the feed writes it; empty for none |
| `items[].pictures` | Hashes. A filled map: every picture seen under that name at that shop (at most 16, newest first: one name can be several parts of a large piece). A bundle: one per slot in the bundle's order, `null` for a slot nobody sent (all `null`: a bundle of maps a trade window showed, nobody sent their pictures yet) |
| `gallery` | Every published picture, linked or not, newest first |
| `gallery[].hash` | The picture |
| `gallery[].name` | The map's own custom name; for a picture sent without one, the name of the filled map it is linked to; empty for none |
| `gallery[].seen` | `{ x, y, z, world }`: where a player last saw it (an item frame's block, or the player's for a map they carried); missing when nobody said |
| `gallery[].places` | The item frames where players saw it, newest first, at most 10: `{ x, y, z, world, at }` (`at`: the day it was last reported); empty when it was only carried or traded |
| `gallery[].at` | The day it was last sent |
| `gallery[].first` | The day it was first found (optional: an index from before it has none) |
| `pieces` | Larger pictures: maps players saw side by side in item frames on one wall, newest first |
| `pieces[].key` | SHA-256 (hex) of `<width>x<height>:` followed by its cells joined with `,`, each `<hash>/<rotation>` or `-` for an empty frame |
| `pieces[].name`, `seen`, `places`, `at` | As in `gallery`; `seen` and `places` are the top-left frame's block |
| `pieces[].width`, `height` | Frames across and down (1–16) |
| `pieces[].cells` | `width × height` entries, row by row from the top left as seen facing the wall: `[hash, rotation]` (rotation: quarter turns clockwise, 0–3) or `null` for an empty frame |

**Colour signatures** (for the website's Similar order, [ADR-049](adr/049-map-art-pictures.md)
section 14): base64 of five lists, the blurred picture's colours and then
each quarter's (top left, top right, bottom left, bottom right), each a count
byte followed by that many (colour index, share) byte pairs, most common
first; the shares of a list add up to about 255. The blurred colours are each
4 ? 4 block's average (in CIELAB, of its visible pixels) as the nearest
palette colour, at most 32; a quarter's are its pixels' own, at most 8. The
website's `src/map-art/map-art-signature.ts` computes them; a picture is
signed within an hour of being sent.

**Near copies** (for the website's stacks, ADR-049 section 17): each pair of
published maps that differ in at most 5 % of their pixels (819): a pixel of
another base colour (a colour index divided by 4) counts one, a pixel only
shaded otherwise a quarter, transparent pixels are all alike; the lower
hash first, with that count. Found within an hour of signing, among the 40 maps most like
each by signature; the website stacks photos within 1 % of each other.

**Times are days:** every `at` is the start of its UTC day (unix seconds, a
multiple of 86,400), so the public index doesn't tell when a player stood at a
frame; the database keeps the exact time, and the order (newest first) comes
from it.

A picture in `gallery` whose hash is also in a shop's `items[].pictures` is
for sale there; one that is a cell of a piece is part of that larger picture
(the website's gallery shows the piece instead). A piece all of whose maps are
in a piece with more maps is a part of that one (a wall's column found before
the whole wall): the website shows only the bigger. Only published pictures are listed: those from the accounts
the site owner trusts ([ADR-048](adr/048-reported-shops.md)). A picture
nobody reported or saw for 180 days is dropped, as is a place nobody reported
for 180 days.
