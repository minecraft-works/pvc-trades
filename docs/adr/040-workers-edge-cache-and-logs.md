# ADR-040: Workers Edge Caching, Compatibility Date and Logs

## Status
**Implemented** - 2026-12

## Context

All four Workers run on the Cloudflare Workers Free plan: 100k requests a day
and 10 ms CPU per request for the whole account, 50 subrequests per request.

- **Shops** (`pvc-shops`): every open tab polls every 60 s (`dataRefreshMs`).
  The Worker answered `Cache-Control: no-cache` with an `ETag`, and kept the
  upstream answer for 15 s in each isolate only. Every poll ran the Worker,
  and every isolate asked the map server again after 15 s.
- **Players** (`pvc-players`): the upstream snapshot was cached for 1 s per
  isolate, so each isolate (and every stream in it) asked the map server once
  a second. The map server is a community resource (ADR-010).
- All Workers had `compatibility_date = "2024-11-01"` and no Workers Logs,
  so failures were only visible through `wrangler tail` at the time.
- The telemetry Worker let every report through when its rate limiter binding
  failed, without any trace of the failure.

The history Worker already used Workers Caching (ADR-029).

## Decision

### 1. Shops: Workers Caching with a short shared TTL

`[cache] enabled = true` (Workers Caching, Wrangler 4.69+) and
`Cache-Control: public, max-age=0, s-maxage=<n>` on 200 and 304 answers, where
`n` is what is left of the isolate copy's 15 s (`UPSTREAM_CACHE_MS`, rounded
up). Cloudflare checks its tiered cache before running the Worker:

- Polls within those seconds are answered by the edge without running the
  Worker (no CPU) or asking upstream; concurrent misses collapse into one run.
  Workers Caching ignores the browser's `no-cache` (ADR-029), so the app's
  refreshes are answered there too, with a 304 when the `ETag` matches.
- When the entry expires, the edge revalidates with the Worker
  (`If-None-Match`), which answers 304 without a body while the data is
  unchanged.
- The browser gets a 304 too. On a `HIT` and on a `REVALIDATED` request alike,
  the edge compares the browser's `If-None-Match` with the cached copy's ETag
  and answers 304 without a body (see "Conditional requests" below), so an
  unchanged poll costs under 1 kB of headers instead of the ~150 kB (Brotli) list.
- No copy is ever older than 15 s, as before: the edge keeps a copy only for
  the rest of the isolate copy's lifetime.
- `max-age=0`: browsers store the answer but revalidate before each use, the
  same as `no-cache` for the app (refreshes use `cache: 'no-cache'`; the
  service worker keeps its own copy, ADR-026).
- `s-maxage` turns off Cloudflare's default of serving a stale copy when the
  Worker fails, so an upstream failure still reaches the app as a 502
  (`no-store`) and shows "refresh failed".
- `Access-Control-Allow-Origin` is `*` for every origin, so no `Vary: Origin`
  is needed. The cache key is the path, query and Worker version: a deploy
  starts with an empty cache.

Cache hits still count as requests against the 100k a day; the gain is CPU
time and upstream traffic, not the request budget.

#### Conditional requests (checked 2026-12-06)

The Workers Cache documentation describes conditional requests only between
the cache and the Worker ("To revalidate … the cache calls your Worker with
conditional request headers built from the validators stored with the
response"; "If your Worker returns `304 Not Modified` … `Cf-Cache-Status` is
`REVALIDATED` and the cached body is served"). It does not say whether the
cache itself answers a client's `If-None-Match`, so this was measured on a
throwaway Worker with `[cache] enabled = true` and on `pvc-shops`:

| Request to the edge | Answer |
|---------------------|--------|
| No validator | 200, `ETag: W/"…"`, `Content-Encoding: zstd`/`br` (`HIT`) |
| `If-None-Match` with the served `W/"…"`, the strong `"…"`, or both forms | 304, no body, `ETag: "…"` (`HIT`, and `REVALIDATED` once `s-maxage` has run out) |
| `If-Modified-Since`, response has `Last-Modified` | 304 |
| `If-Modified-Since`, response has an ETag only | 200 (nothing to compare) |
| `If-None-Match` with the quotes missing (`W/abc…`) | 200: not a valid entity tag, so nothing matches |

- The edge compares entity tags weakly, so Cloudflare weakening the tag when
  it compresses (`"…"` becomes `W/"…"`) does not break 304s. Neither a weak
  ETag from the Worker, `Last-Modified`, `no-transform` nor a different
  `Cache-Control` is needed.
- A browser polling with `fetch(url, { cache: 'no-cache' })`, as the loader
  and the service worker do, sends the stored `W/"…"` and gets 304s from the
  edge (seen in Chrome DevTools against production).
- `wrangler tail pvc-shops` shows the Worker answering 304: those are the
  edge's revalidations of its own copy, not the browsers' polls.
- A report that the edge "always answers 200" came from `curl.exe -H
  "If-None-Match: $etag"` in Windows PowerShell 5.1, which drops the double
  quotes inside a native command's argument: curl sent `W/abc…`, the last
  row above. Escape them (`$etag -replace '"', '\"'`) or use Node or a
  browser; `curl -v` shows the header actually sent.

Turning Workers Caching off would not save any bytes: the Worker would answer
the same 304s itself.

#### No promise shared between requests (2026-12-23)

The Worker shares only finished data between requests (the isolate copy, the
admin shops), never a promise in flight. The runtime now drops a promise once
the request that created it has ended ("This promise was created by a request
that has since ended…", flag `handle_cross_request_promise_resolution`).
Until 2026-12-23 the Worker shared one upstream request between concurrent
requests. When the request that started it was cancelled, the shared promise
never settled and its `finally` never cleared it, so every later request of
that isolate answered 502 and the app showed no trades. Concurrent misses
of one isolate now each send their own conditional request upstream (a 304
of under 1 kB while the data is unchanged); the edge still collapses
concurrent misses into one run. The players Worker still shares its upstream
request, kept alive with `waitUntil` and abandoned after its timeout (§2).

### 2. Players: edge cache for the JSON list, shared upstream answers

- `[cache] enabled = true`. The JSON list (`GET /` and every path but
  `/stream`) is served with `Cache-Control: public, max-age=0, s-maxage=1`,
  so polls (the fallback of the player feed, the first position of
  navigation) from all data centres share one Worker run per second.
  The list has no `ETag` or `Last-Modified`, so every poll gets the full
  list (about 2 kB with Brotli), as it did with `no-store` before; it
  changes nearly every second anyway, so validators would rarely match.
- `/stream` stays `Cache-Control: no-store, no-transform`: Workers Caching
  bypasses it and streams it through. Errors are `no-store`.
- The upstream request carries
  `cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 1, '300-599': -1 } }`:
  Cloudflare keeps a successful answer for one second so the isolates of a
  data centre can share it; errors are not kept. Since compatibility date
  2025-04-02 (`request_cf_overrides_cache_rules`) these settings win over
  Cache Rules. The map server is itself behind Cloudflare, and a `fetch()` to
  another zone reads through that zone's cache, which may ignore them; the
  1 s isolate cache bounds the requests either way.
- A position can now be up to about 2 s old (edge or upstream copy plus the
  isolate copy). The interpolation (ADR-011) smooths between samples and
  does not depend on their age.
- A stream stops at once when its request's `signal` aborts (the client
  disconnected; `enable_request_signal`), instead of at its next write.
- The stream limits are unchanged: at most one upstream check per second for
  30 s, within the 50 subrequests.

If streams ever stall behind the cache (the feed falls back to polling when
no event arrives within 4 s), set `[cache] enabled = false` for the players
Worker; nothing else depends on it.

### 3. Compatibility date 2026-12-01

All four Workers moved from 2024-11-01 to 2026-12-01, the latest flag date
before today. Flags that turned on in between and touch what the Workers use
(fetch, streams, Request/Response, Headers, URL, cache, D1):

| Date | Flag | Effect here |
|------|------|-------------|
| 2024-11-11 | `cache_option_enabled` | `fetch(…, { cache: 'no-store' })` is allowed; not used |
| 2024-12-16 | `fixup-transform-stream-backpressure` | The players stream's `TransformStream` now applies backpressure: `write()` waits until the runtime reads the chunk. The pump awaits each write, so a slow client only slows its own stream; a gone client still makes writes fail. The unit tests (Node's spec streams) already behaved this way |
| 2025-04-02 | `request_cf_overrides_cache_rules` | The players upstream `cf` cache settings take precedence over Cache Rules |
| 2025-05-19 | `cache_api_request_cf_overrides_cache_rules` | Cache API only; not used |
| 2025-08-07 | `cache_no_cache_enabled` | `cache: 'no-cache'` allowed in `fetch`; not used |
| 2025-09-01 | `strip_authorization_on_cross_origin_redirect` | The history Worker's GitHub dispatch sends `Authorization`; a cross-origin redirect would now drop it (GitHub's API answers directly) |
| 2025-11-17 | `enable_ctx_exports` | `ctx.exports` exists; not used |
| 2026-02-10 | `enable_nodejs_global_timers` | Only with `nodejs_compat`, which no Worker enables: `setTimeout` is unchanged |
| 2026-02-24 | `text_decoder_replace_surrogates` | UTF-16LE only; telemetry decodes UTF-8 |
| 2026-03-03 | `unhandled_rejection_after_microtask_checkpoint` | Fewer false `unhandledrejection` events; no handler relies on them |
| 2026-03-24 | `writable_stream_spec_compliant_writer` | Writer lock and release fixes; the players stream never releases its writer |
| 2026-11-17 | `new_module_registry` | Wrangler bundles each Worker into one ES module without import attributes, `require()` or `import.meta`; the dry-run builds are unchanged |
| 2026-11-17 | `enable_request_signal` | `request.signal` aborts when the client disconnects; the players stream uses it |
| 2026-11-17 | `cache_option_preserves_cache_control` | Only with the `cache` option; not used |
| 2026-11-17 | `pipe_to_backward_propagation` | `pipeTo()`; not used |
| 2026-12-01 | Temporal API | A new global; not used |

Not crossed: `fetch_redirect_error` (2026-12-22). No flag in the range
changes D1, `Headers`, `URL` or `Response.json()`. The remaining flags of the
range concern Node.js modules (`nodejs_compat` is off), Python, Durable
Objects, WebSockets, containers, Workflows, RPC or static assets, none of
which these Workers use.

### 4. Workers Logs

`[observability] enabled = true` on every Worker (and the telemetry Worker's
`dev` environment, which does not inherit it). Free plan: 0.5 GB of
ingestion a day for the account, kept 7 days. `head_sampling_rate`:

| Worker | Rate | Why |
|--------|------|-----|
| shops | 0.05 | Uniform polls every 60 s per tab: 5 % shows error rates and CPU time |
| players | 0.05 | One stream every 30 s per navigating user, also uniform |
| telemetry | 1 | Few requests (one beacon per sampled page view); a failing rate limiter logs a warning that must not be sampled away |
| history | 1 | Most reads are edge cache hits; the hourly Cron trigger's failures must not be sampled away |

Even at rate 1 everywhere, the 100k requests a day would stay well under the
ingestion allowance; the sampling keeps room for the rare events.

### 5. Telemetry: visible fallback when the rate limiter fails

The report still goes through when the rate limiter binding throws, but the
Worker logs `console.warn('Rate limiter failed, …')` (captured by Workers
Logs) and falls back to a per-isolate cap of 30 accepted reports a minute
(`FALLBACK_LIMIT_PER_MINUTE`); over it, the answer is 429 as with the
limiter. The real rate is one beacon per sampled page view, so the cap only
stops a flood during the outage.

## Verification after deploy

Local tests do not exercise Workers Caching. After deploying:

- `curl -sI https://pvc-shops.minecraft-works.workers.dev/` twice within a few
  seconds: the second shows `cf-cache-status: HIT` and the same `etag`.
- `curl -s -o /dev/null -w '%{http_code}\n' -H 'If-None-Match: W/"<etag>"' https://pvc-shops.minecraft-works.workers.dev/`
  prints 304 (in Windows PowerShell 5.1 write the quotes as `\"`, see
  "Conditional requests" above).
- `curl -sI https://pvc-players.minecraft-works.workers.dev/`: `HIT` within a
  second of a first request; `curl -N …/stream` prints `retry`, `players` and
  `ping` events as they happen (`cf-cache-status` is `BYPASS` or `DYNAMIC`).
- Workers & Pages → each Worker → Observability shows sampled invocations.

## Consequences

- Shop polls mostly cost no CPU and no upstream request; the map server sees
  about one shops request per 15 s per upper-tier data centre instead of per
  isolate. Data is at most 15 s old, as before.
- The players JSON route costs one Worker run per second network-wide;
  streams are unchanged apart from stopping sooner after a disconnect.
- Requests are counted as before: Workers Caching does not save the daily
  request budget.
- A deploy empties the Workers caches (the version is part of the key).
- Workers Logs replace `wrangler tail` for looking back at failures.
