# ADR-027: Player Positions over Server-Sent Events

## Status
**Implemented** - 2026-11. **Amended** 2026-12 (ADR-040): the JSON list is
cached at the edge for a second, the upstream request asks Cloudflare to share
its answer for a second, and a stream stops as soon as its client disconnects.

## Context

The shop map and live navigation polled the players Worker every
`squaremap.playerRefreshMs` (1 s), each with its own poller. One navigating
user made 3,600 Worker requests an hour. Both Workers (`pvc-shops`,
`pvc-players`) run on the Cloudflare Workers Free plan, whose limits are per
account:

- 100,000 requests a day, shared by every Worker and every user;
- 10 ms CPU and 50 subrequests per request.

The map server (`players.json`) is a community resource: the Worker keeps a
1 s isolate-level cache so that all clients of one isolate cause at most one
upstream request per second (ADR-009, ADR-010). The interpolation of player
markers (ADR-011) expects at most one sample per second and smooths between
them.

## Options

| | Requests per navigating hour | Upstream load | Fit with the Free plan |
|---|---|---|---|
| Polling every 1 s (before) | 3,600 | ≤ 1/s per isolate | Uses the daily budget fast |
| Slower polling (5 s) | 720 | ≤ 1/s per isolate | Fits, but markers lag 5 s |
| **SSE per connection, 30 s streams** | **120** | ≤ 1/s per isolate | ≤ 30 subrequests per stream, little CPU per tick |
| Durable Object fan-out (SSE or WebSocket) | 120 | exactly 1/s | An alarm every second is 86,400 invocations a day, the whole budget; the open stream keeps the object awake |
| WebSocket from the Worker | 1 per connection | ≤ 1/s per isolate | Long-lived; needs a Durable Object to fan out, as above |

## Decision

### Worker: `GET /stream`

The players Worker answers `/stream` with `text/event-stream`
(`Cache-Control: no-store, no-transform`, `Access-Control-Allow-Origin: *`,
`Access-Control-Allow-Headers: Last-Event-ID`). Every other `GET` path keeps
the JSON list exactly as before; `HEAD`, `OPTIONS` and the 405 for other
methods are unchanged (`HEAD /stream` returns the stream's headers and no
body).

A stream writes:

1. `retry: 1000` — the browser reconnects 1 s after the stream ends.
2. The current snapshot, unless the request's `Last-Event-ID` is its id (the
   client has it already).
3. Every `STREAM_TICK_MS` (1 s) it reads the shared cache (one upstream
   request per second per isolate, shared with the JSON route and every
   other stream) and sends a new snapshot only if the players changed:
   `id: <id>`, `event: players`, `data: {"players":[…],"t":<fetch time ms>}`.
   The data is the JSON route's shape plus `t`; the client ignores `t`.
4. `event: ping` (`data: <ms>`) when nothing was sent for `STREAM_PING_MS`
   (10 s), and at once when the snapshot was skipped. A named event, not a
   comment: `EventSource` hides comments, and the client watches for events.
5. The stream ends after `STREAM_MAX_MS` (30 s: at most 30 upstream checks,
   within the 50-subrequest limit), after `STREAM_MAX_FAILURES` (5)
   upstream failures in a row, or when the client goes away (its request's
   `signal` aborts, or a write fails).

The cache serialises each upstream response once. The event id is the time
the content was first fetched and stays the same while the players don't
move, so a reconnect with `Last-Event-ID` skips an unchanged snapshot. Events
are full snapshots, never deltas, so no replay buffer is needed.

### Worker: caching across isolates (2026-12, ADR-040)

- Workers Caching (`[cache] enabled = true`) serves the JSON list with
  `Cache-Control: public, max-age=0, s-maxage=1`: repeat polls within a
  second are answered by Cloudflare's edge without running the Worker.
  `/stream` stays `no-store, no-transform` and is never cached; errors are
  `no-store`.
- The upstream request sets `cf: { cacheEverything: true, cacheTtlByStatus:
  { '200-299': 1, '300-599': -1 } }`, so the isolates of a data centre can
  share one map server answer per second. The map server is on another
  Cloudflare zone, whose cache may ignore these settings; the 1 s isolate
  cache still bounds the requests.
- A position is at most about 2 s old (edge or upstream copy plus the isolate
  copy); the interpolation (ADR-011) is unaffected.

### Client: one shared player feed

`src/map/player-feed.ts` (lazy chunk `player-feed`, loaded with Leaflet by
`loadPlayerFeed()` in `player-feed-loader.ts`) is one feed per page,
subscribed to by the shop map (`shop-map-players.ts`) and live navigation
(`nav-player-poll.ts`):

- The first subscriber opens an `EventSource` (when the page is visible);
  the last one to unsubscribe closes everything. A later subscriber gets the
  latest list at once.
- A `players` event is parsed with `PlayersDataSchema.safeParse`; invalid
  data is ignored.
- Fallback to polling (the visibility poller with `fetchPlayers`, every
  `playerRefreshMs`) when the browser has no `EventSource`, the stream errors
  with `readyState === CLOSED` (404, wrong content type), no event arrives
  within `FIRST_EVENT_MS` (4 s) of opening (a proxy that buffers), or no
  event for `STALE_MS` (25 s). An `error` while `CONNECTING` is the normal
  end of a 30 s stream and is left to the browser's reconnect.
- After a fallback the stream is tried again after `RETRY_MS` (60 s); the
  first stream event stops the poller.
- While the page is hidden the stream is closed and polling stops; when it
  is shown the feed reconnects (or resumes polling if the stream failed
  less than a minute ago).

Each update goes to `playerPositionService.pushSample()` with
`performance.now()` exactly as before, so ADR-011 is unchanged: the Worker
coalesces to at most one sample per second. Navigation's first position
before the map opens is still a one-off JSON fetch.

`npm run dev:players` serves `/api/players/stream` from the Worker code too,
piping the stream chunk by chunk.

## Consequences

- A navigating user costs about 120 Worker requests an hour instead of
  3,600; the shop map and navigation share one connection. The map server
  sees no more requests than before (fewer since ADR-040 where Cloudflare
  shares upstream answers between isolates).
- Positions arrive when they change, not on a fixed schedule. When nobody
  moves no `players` event is sent; markers keep their last position.
- Streams are recycled every 30 s; the reconnect costs one request and, with
  `Last-Event-ID`, usually no data.
- Polling stays as the fallback, so blocked streams, old browsers and the
  E2E fixtures (the stream is mocked as 404 by default) keep working.
- The stream mock in tests (`mockPlayerStream()`) answers each connection
  with a finished body; the browser reconnects after the mock's `retry`.
- If concurrent viewers grow past ~50, or the map server operators ask for
  fewer requests, revisit a Durable Object with WebSocket hibernation.
