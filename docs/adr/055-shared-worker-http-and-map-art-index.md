# ADR-055: Shared Worker HTTP plumbing, and the map art index built on write

## Status
**Implemented** - 2026-12

## Context

Four Workers (history, shops, players, telemetry) each carried their own copy
of the same HTTP plumbing: echoing an allowlisted origin, JSON error answers
that no cache keeps, weak entity tag comparison, and (telemetry only) a body
read with a size cap. The copies had drifted in small ways, and the history
Worker had grown to 449 lines (`index.ts`) plus 413 (`map-art.ts`), with the
route table as a chain of `if (url.pathname === …)`.

`GET /map-art` built the map art index (docs/map-art.md) on every request
that reached the Worker: five whole tables (`map_art`, `map_gallery` joined
with `map_picture`, `map_piece`, `map_place`, `map_bundle`), one JSON
stringify and a SHA-1 of the result. Workers Caching keeps the answer
15 minutes, but per data centre: every data centre that serves a player
rebuilt it. In December 2026 the index was 1.0 MB (2,523 pictures, 355
larger pictures, 41 shops), so each build read several thousand rows of
D1's free 5 million a day and the reads grew with the collection (ADR-049
section 12).

## Decision

### 1. `workers/shared`: HTTP helpers and a route table

`workers/shared/http.ts`:

- `allowedOrigin(request, allowList)` and `corsHeaders(origin, extra)`:
  always `Vary: Origin`; the origin (and `extra`) only when allowlisted.
- `json(body, init)` and `error(status, message, headers)`: an error is
  `{ "error": message }` with `Cache-Control: no-store`, whatever headers it
  is given.
- `matchesEtag(request, etag)` (weak comparison, lists) and
  `conditional(request, response, headers)`: 304 with the answer's headers
  when its `ETag` is current, else the answer, with `headers` (CORS) added.
- `sha1Hex(text)`, for content entity tags.
- `readBody(request, maxBytes)` → `{ ok: true, text }` or
  `{ ok: false, status: 413 }`, counting the bytes as they arrive
  (Content-Length can be missing or wrong), and `isDeclaredTooLarge()` for a
  check before anything else is spent on the request.

`workers/shared/router.ts`: `createRouter(routes, { notFound,
methodNotAllowed })`, a table of `{ method, path, handle }` where a path is
exact text or a RegExp that must match the whole path (its named groups are
the handler's parameters). The first route whose path and method match
answers; a path that only other methods have is `methodNotAllowed`, an
unknown one `notFound`. `ANY_PATH` matches every path, so a catch-all goes
last.

Every Worker that answers a POST reads its body through `readBody` with an
explicit cap: telemetry's `POST /collect` 16 KiB. (The sync Worker reads
its JSON bodies through `readBody` too, in its `readJson` (2026-12), capped
by `SYNC_LIMITS` on every POST: the message limit by default, larger ones
for map art and groups; a body over its cap is answered 400 `invalid` as
before, not 413.) Wrangler bundles
`workers/shared` into each Worker that imports it; the deploy workflow
already runs on any change under `workers/**`.

The refactor kept every answer as it was: the Workers' tests pin each kind of
answer's full header set (status, CORS, caching, validators, errors) and were
written before the move.

### 2. The history Worker in route files

| File | Holds |
|------|-------|
| `index.ts` | The route table, CORS and 304 for every answer, 503 on a failure, the Cron |
| `routes/history.ts` | `GET /history`: query, window, points |
| `routes/map-art.ts` | The map art routes (index, picture, signatures, groups) |
| `routes/no-query.ts` | 400 for a query string on a route that takes none |
| `snapshot-answer.ts` | The snapshot window and per-snapshot entity tag of `/history`, `/trends`, `/new-trades` |
| `map-art-index.ts` | Builds the index's text from the five tables |
| `map-art-index-store.ts` | Stores the index and serves the stored copy (section 3) |
| `retention.ts` | The daily retention run |
| `rows.ts` | Typed columns and runs of rows |

The players Worker likewise splits its upstream cache (`upstream.ts`) and
event stream (`stream.ts`) from its route table. No Worker source file
outside the sync Worker exceeds 300 lines.

The sync Worker followed (2026-12): `index.ts` holds the route table (on
`createRouter`, every unknown path or method 404 `not-found` as before),
origins and CORS; the routes live in `routes/pairing.ts`, `routes/devices.ts`,
`routes/shops.ts`, `routes/map-art.ts` and `routes/ws.ts`, with who is
calling (tokens, rate limits, a game report's account) in
`routes/callers.ts`; errors are `error()` of `workers/shared/http.ts`, and
its own `http.ts` keeps only the no-store answers, JSON bodies through
`readBody`, bearer tokens and requests to its Durable Objects. The account
store is split into the device table (`account-devices.ts`) and the entry
table (`account-entries.ts`). Its answers were pinned first
(`workers/sync/index.test.ts`).

### 3. The map art index built on write, served in O(1) rows

Migration 0015 adds:

| Table | Row |
|-------|-----|
| `map_art_index` | one row: the stored body's `etag`, its number of `parts`, `dirty`, `built_at` (when its last build began) |
| `map_art_index_part` | the body in parts of at most 500,000 characters (≤ 1.5 MB as UTF-8; a D1 row holds 2 MB), with the `etag` of their build |

and triggers on the five tables the index lists: any insert, update or
delete of a row it lists (for the tables with `pending`, a published row
before or after) runs `UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND
dirty = 0`. The writes need no code change and none can be forgotten: the
sync Worker's map art reports (pictures, places, pieces, bundles, the
promotion of a newly trusted account's rows) and the history Worker's
retention run mark it alike. The UPDATE writes a row only when the index
was clean, so a burst of reports costs one written row. A pending row never
marks it; the colour signatures the snapshot job writes to `map_picture`
are not in the index and don't either.

`GET /map-art` (`respondMapArtIndex`):

1. Reads the state row by its primary key (1 row).
2. Dirty, and its last build began at least 5 minutes ago: takes the rebuild
   with a compare-and-set (`UPDATE … SET dirty = 0, built_at = now WHERE
   dirty = 1 AND built_at = <read> RETURNING id`), so of the requests that
   find it due exactly one rebuilds. It builds the text as before, and stores
   the parts and the new `etag` in one batch (a reader sees all of one
   build). A write during the build marks it dirty again, so it is never
   lost. A failed build marks it dirty again and answers 503 as before; a
   failed store is logged, marks it dirty, and the built index is served.
3. Otherwise, a current `If-None-Match` gets 304 (1 row read in all);
   anything else reads the parts of the stored build (1 row per 500,000
   characters: 3 at 1 MB) and joins them.
4. Not stored yet (its first build runs in another request) or replaced
   between the two reads: built for this request only, as before.

The text is what the builder made, byte for byte, so the entity tag
(`"m1-<16 hex of its SHA-1>"`) and the JSON the game mod reads are unchanged
(docs/map-art.md, its example). A test pins the entity tag of an index with
every kind of row, built and stored, from before the change.

Cost: an uncached GET reads 1–4 rows instead of every published picture,
piece, place and bundle; the CPU is a string join instead of a JSON build and
a SHA-1. A rebuild reads what one GET used to, at most once per 5 minutes for
all data centres together (at most 288 a day, and none while nothing
changes), and writes one row per part.

Freshness: a change shows within 5 minutes of the last build plus the edge's
15 minutes (`max-age=900`), where it was the edge's 15 minutes alone. The
page that arranges a picture by hand shows it at once from its own state, as
before (ADR-049 section 11); the mod reads the index every 5 minutes.

A trusted player's own edits on the website are the exception (2026-12): a
layout saved by hand (`POST /map-art/piece` from a browser) and a removed
piece (`DELETE /map-art/piece/<key>`) also set `built_at = 0` (with
`dirty = 1`, in the same batch as the edit, `workers/sync/map-art-pieces.ts`),
so the next `GET /map-art` rebuilds whenever the last build was, and the
player who reopens the Map Art page sees the edit, not the stored copy from
before it. These edits are rare and made by hand; the mod's reports only mark
the index and stay throttled. A rebuild that runs while such an edit lands
finds `built_at` changed and is simply followed by another. Group moves need
nothing: the groups are not in the index (`GET /map-art/groups` reads its
table directly).

## Alternatives

- **Rebuild in the writers** (the sync Worker after each report batch): every
  report would read the whole collection, and the mod reports often (places
  as a player walks). Several write paths would each have to remember it.
- **Rebuild on every GET that finds it dirty, without the 5 minutes**: under
  steady reports it is dirty at almost every GET, so each data centre's miss
  would rebuild, as before.
- **Rebuild in the hourly snapshot job**: an hour is too stale for a picture
  a trusted player just added; and the job runs on GitHub, not next to the
  writes.
- **KV for the blob**: one more binding and namespace in two Workers, KV's
  own eventual consistency (up to 60 s) on top of the edge cache, and its
  free 1,000 writes a day; D1 already holds the rows and gives the
  compare-and-set and the triggers.
- **One TEXT row for the body**: the index passed 1 MB in December 2026 and
  D1 rows end at 2 MB.

## Consequences

- A new table or column the index lists needs its triggers in the same
  migration, or changes to it show only after another change marks the index.
- Tests that read the index after several writes within one test move the
  last build back (`UPDATE map_art_index SET built_at = 0`): the 5 minutes
  apply in tests as in production.
- The history Worker must deploy after migration 0015 (the deploy workflow
  applies migrations first, ADR-029); the sync Worker needs no change, the
  triggers live in the database.
- New Worker code uses `workers/shared` for CORS, errors, entity tags, body
  caps and routing instead of its own copies.
