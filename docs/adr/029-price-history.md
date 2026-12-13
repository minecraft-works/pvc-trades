# ADR-029: Price History

## Status
**Implemented** - 2026-11

## Context

The shop feed is a snapshot: it has no timestamps and no history. The
dashboard kept about 30 hours of snapshots in the browser (since removed,
ADR-034), which was per device and too short to say whether a price is high for the
item. Players asked "is 14 diamonds for an Elytra a lot right now, or should
I wait?".

The data is hosted on Cloudflare **Workers Free**, shared by all Workers of
the account:

| Limit | Value | Consequence |
|---|---|---|
| CPU per request / per Cron run | 10 ms | Parsing the ~2–3 MB feed alone takes longer: no Worker may valuate shop data |
| Requests | 100k/day per account | The history API must be cheap and cacheable |
| Cron Triggers | 5 per account | One is enough (hourly: retention and the snapshot trigger) |
| D1 | 5 GB, 5M rows read/day, 100k rows written/day | Write only what changed; bound full scans |

## Decision

### 1. Compute in GitHub Actions, store in D1, serve from a read-only Worker

- **Snapshot job** (`scripts/history-snapshot.ts`, workflow
  `.github/workflows/history-snapshot.yml`, hourly at :17, and dispatched by
  the history Worker when that schedule leaves an hour out, §6b): Node + tsx imports
  the app's own valuation code, fetches the configured `dataUrl`, summarises
  the market and writes the changed rows to D1 over the D1 HTTP API
  (`scripts/history/d1-client.ts`). Secrets `CLOUDFLARE_ACCOUNT_ID` and
  `HISTORY_D1_TOKEN` (a token with *D1: Edit* only), variable
  `HISTORY_DATABASE_ID`. Without them the workflow is skipped, not failed.
  So is a run before the "Deploy Workers" workflow has applied the
  migrations: the job finds no tables (`missingTables()`) and ends with a
  `::notice::` instead of failing every hour.
  `concurrency: history-snapshot` keeps runs from overlapping, and the first
  complete run of an hour wins: a later run in the same hour finds the hour's
  `snapshot` row (one primary-key read) and writes nothing (the new trades of
  ADR-034 included), so a snapshot never changes after it was served. `--dry-run`
  computes the summary without credentials and writes nothing.
- **Worker** `workers/history` (`pvc-history`): read-only API plus an hourly
  Cron (daily retention, and the snapshot trigger below). It never parses
  shop data, so it stays far below 10 ms.
- The valuation code runs in Node because `src/valuation/` imports the three
  config stores directly (not the stores barrel) and those stores have a
  public `set()` for data read from disk. A dependency-cruiser rule
  (`valuation-no-ui-stores`) keeps it that way.

### 2. What is recorded

Per (item, currency) pair, from in-stock single-cost trades in base units
(`summarizeMarket`, `src/valuation/market-summary.ts`): the **median** unit
price, the **minimum**, the number of **offers** and of **independent shops**
(ADR-001). These are the numbers the deviation model compares a trade with
(ADR-018, ADR-019); pairs with fewer than `minIndependentShopsPerItem`
independent shops have no trusted median and are not recorded. Names are the
lowercase valuation names (e.g. `elytra`, `diamond sword [sharpness 5]`), at
most 128 characters.

Aggregated public prices only: no owners, shop names or coordinates. (The
new trades of ADR-034 record trade keys, which hold the shop's coordinates
and item names as the public feed does; still no owners.)

### 3. Data model: change-only step series

`workers/history/migrations/0001_init.sql`: `pair(id, item, currency)`,
`price_point(pair_id, ts, median, min, offers, shops)` (`WITHOUT ROWID`,
primary key `(pair_id, ts)`, no other index) and `snapshot(ts, model, trades,
pairs, changed)`. `0002_snapshot_model_index.sql` adds `snapshot(model, ts)`,
so the Worker finds the first and latest snapshot of a model with two index
lookups instead of scanning the snapshots on every uncached request.
`0003_trade_seen.sql` adds the new trades' table (ADR-034), which the job
writes before the snapshot row; `0004_trade_seen_gone_index.sql` adds the index
that retention seeks to delete the trades gone for a month.

- A point holds from its `ts` (hour-aligned unix seconds) until the next point
  of the same pair. Missed runs only lower the resolution.
- `diffSnapshot` (`src/valuation/history-diff.ts`) writes a row only for new
  pairs, a median that moved more than 0.5 %, a changed minimum, offer or shop
  count, and vanished pairs (`median` NULL, `offers` 0). Stock is ignored: it
  changes with every purchase.
- The job reads each pair's latest row with
  `FROM pair p CROSS JOIN price_point pt ON pt.pair_id = p.id AND pt.ts =
  (SELECT max(ts) FROM price_point WHERE pair_id = p.id)`. D1 has no `ANALYZE`
  statistics, and with a plain `JOIN` SQLite may scan `price_point` as the
  outer table with a correlated subquery per row: every row read every hour,
  several million reads a day once the table grows, beyond the 5M/day Free
  quota. `CROSS JOIN` fixes the order (walk `pair`, two primary-key lookups
  per pair); a unit test checks the query plan has no `SCAN pt`.
- Rows are written in chunks of 500 as one JSON parameter
  (`json_each`, `->>`), with `INSERT OR IGNORE`; a chunk's two statements and
  up to 10 statements in all go in one request of the D1 HTTP API's `batch`
  form (`scripts/history/d1-client.ts`, `runStatements`). That is a tenth of
  the round trips, and a batch is one transaction, so a chunk's `pair` rows
  and points never land apart. The `snapshot` row is written
  last, so a run that failed halfway is completed by the next run in the hour
  and keeps the points already written.
- The D1 client gives each request a 30 s timeout and tries a failed one up
  to 4 times with exponential backoff and full jitter (500 ms doubling, at most
  15 s, or the `Retry-After` of a 429), for transient failures only: network
  errors, timeouts, HTTP 429 and 5xx. SQL errors and other 4xx fail at once.
  This is safe because every statement the job sends can run twice with the same
  result (`INSERT OR IGNORE`, upserts that keep `first_seen` when the key is
  present, an `UPDATE` that only matches `gone_at IS NULL`, deletes); a
  test replays every batch twice. A new statement must keep that property.
- The job downloads the feed with a 60 s timeout and refuses a body over 50 MB
  (the declared `Content-Length`, then the bytes streamed; the feed is ~2 MB),
  so a stalled or runaway feed fails the step instead of using the workflow's
  10 minutes.
- More than 20,000 changed rows fails the run without writing, to protect the
  write quota.

### 4. Versioning

`HISTORY_MODEL_VERSION` (`src/constants/history-snapshot.ts`, a copy in the Worker) is stored
with every snapshot. When the base units or the valuation change, bump it
(ADR-018; it was bumped together with the browser snapshot key until that
went away, ADR-034): the next run writes every pair
(a keyframe) and the API only returns points from the first snapshot of the
current model on. The history restarts; older medians are not comparable.
Bump it too when `getTradeKey()` changes: the next run records every trade
under its new key as baseline, not as new (ADR-034).

### 5. API

`GET /history?item=<name>&currency=<name>&days=<n>` →
`{ item, currency, from, to, points: [[ts, median|null, min|null, offers, shops], …] }`,
including the point that holds at the window start. Without `currency`:
`{ item, from, to, series: [{ currency, points }] }` for the three currencies
with the most offers now (for a later watchlist trend).

- Names are trimmed and lowercased, at most 128 characters; `days` snaps to
  7, 30, 90 or 365; anything else is a 400. Only GET and OPTIONS.
- `at=<snapshot>` (optional, unix seconds) names the snapshot the client
  expects: the trade details pass the `to` of `/trends`, so each snapshot has
  its own URL and the edge cache can't answer with an older snapshot's
  history (Workers Caching ignores the browser's `no-cache`). Only the latest
  snapshot is answered: any other `at` gets a `302` to the latest's URL with
  `Cache-Control: no-store`, after the two snapshot index lookups and without
  reading points, so made-up values cost no more than a 304 and never fill
  the edge cache. A malformed `at` is a 400.
- `to` is the latest snapshot, so a response only changes with a snapshot:
  `ETag: "<latest snapshot ts>-<model>"` (304 on match) and `Cache-Control:
  public, max-age=900, stale-while-revalidate=3600`, with `Vary: Origin`
  because CORS is echoed per origin. Browsers cache and revalidate with these.
- Edge caching uses **Workers Caching** (`[cache] enabled = true` in
  `wrangler.toml`, Wrangler 4.69+, which `wrangler-action`'s default `4`
  resolves to): Cloudflare answers repeat requests from its tiered cache per
  `Cache-Control`, one variant per `Origin`, without running the Worker or
  reading D1, and collapses concurrent misses. The Cache API (`caches.default`)
  is not used: its operations only work on custom domains and do nothing on
  `pvc-history.*.workers.dev`. If Workers Caching is unavailable on the plan,
  the API still works; every request then costs one Worker run and the D1
  reads, bounded by the browser cache.
- CORS: the request's `Origin` is echoed only when it is in `ALLOWED_ORIGINS`
  (`wrangler.toml`), always with `Vary: Origin`, and `Date` is exposed
  (`Access-Control-Expose-Headers`) for the trends client's clock.

### 5b. Trends of all pairs

`GET /trends` → `{ from, to, since, trends: { "<item>|<currency>": <change in percent> }, windows: { "24h": {…}, "7d": {…} } }`
(`workers/history/trends.ts`): every pair whose **cheapest price** (`min`; the
median until shape 4, see "Cheapest, not median" below) moved since the
previous snapshot, for the trend arrows in the trade rows, and (since
2026-12, shape 2) over the last 24 hours and 7 days, for the price change
filter (ADR-023 §7). `to` is the latest
snapshot, `from` the one before (0 without one), and (since shape 3) `since`
the first snapshot of the current model (0 without one): the history is as
long as `to` − `since`, so a window of N seconds has data once
`since` + N ≤ `to`, and the price change menu greys out the windows that
do not (ADR-023 §7). `since` is the model start `loadWindow()` already reads
(`min(ts)` over the `snapshot_model_ts` index), so it costs no extra query. Keys are the lowercase
valuation names joined like the client's `getPairKey()`, so a row finds its
pair with one map lookup; a flat object is the compact shape (gzip and brotli
take out the repeated currency names, and it needs no nesting to look up).

- **Shape versions.** `trends` stays the last hour, so clients from before
  `windows` keep working against the new Worker (a `looseObject` schema ignores
  the extra key), and the client takes an answer without `windows` (a Worker
  before shape 2) as the last hour only: the longer windows are then empty.
  Shape 3 added `since`: it is optional in the client schema, so the new client
  works against a Worker that does not send it yet, and then every window
  counts as available; older clients ignore it. The shape is part of the ETag
  (`"<to>-<model>-s4"`), so a copy cached before
  the Worker changed is not revalidated as current for the same snapshot.
  Shape 4 changed what the numbers measure (below), not their form, so
  clients before it keep working and read cheapest-price changes.

- **Cheapest, not median** (2026-12, shape 4). The change was first the
  median's, which answers "did the market move", not "can I buy cheaper
  now": a dear shop closing moved the median down though no price had
  dropped, and the percentage was printed on every offer of the pair, though
  only some offers had anything to do with it. Now the change is the
  cheapest price's (`min`, already recorded in every point, so there is no
  model bump and the history stays): what a buyer pays, and what the
  watchlist alerts follow. A dear shop closing changes nothing; the
  cheapest shop closing shows as dearer. Only the offers at the pair's
  cheapest price carry the change in the rows and the price change filter
  (`trendStore.forTrade()`, from the in-stock prices of the shop data; the
  trade details, which are about the pair, use `forPair()`); a dearer offer
  shows no arrow and the filter leaves it out. The aggregates cannot tell a
  shop lowering its price from a new cheaper shop opening; both really made
  the cheapest price drop. `trendOf()` takes a `metric` (`'min'` here, the
  median by default).

- **The last hour** (2026-12; first 7 days, briefly 24 hours): the cheapest price at
  the latest snapshot (with at least 2 independent shops, the default
  `analysis.minIndependentShopsPerItem`, a constant in the Worker) against the
  one that held at the previous snapshot, both in the current model. The
  previous snapshot's time comes from the `snapshot` table, not `to` − 1 h,
  so a late or skipped run compares with the snapshot actually before it.
  When that one is more than 2 hours older than the latest (the job did not
  run for a while) or belongs to another model, `trends` is empty: a change
  over a longer gap would read as an hourly one. Points are only written at
  snapshot times, so the result equals `trendOf()` over `/history?days=30`
  with a one-hour window whenever there is no gap; a unit test checks the two
  agree pair by pair.
- **24 hours and 7 days** (`windows`): `trendOf()` (metric `min`) with `windowDays` 1 and 7
  and `now` = `to`, as the trade details read them from the chart's points:
  the cheapest price that held at `to` − the window against the one at `to`, the
  same minimum shops and threshold, in the current model. A window needs a
  point at or before its start in the current model, so it stays empty
  until the history is that old (no gap rule: a late snapshot only delays
  `to`). The same unit test compares all three windows with `trendOf()`
  pair by pair, so the row's 24-hour value and the details' line agree for
  the same snapshot.
- **Only real moves:** with the step model most pairs did not change within
  an hour (0 %), and a steady arrow on thousands of rows is clutter. Only
  changes of at least 3 % either way are sent (`PRICE_TRENDS.FLAT_PCT`, a
  copy in the Worker); the rows show no arrow for the others.
- **Truncated, not rounded:** the change is sent truncated toward zero to one
  decimal (`-12.37` → `-12.3`). The client reads it like the dialog: the
  3 % threshold and `Math.round(|x|)` for the label; truncation keeps both
  decisions equal to the exact value, rounding would not (2.96 would become
  3.0).
- **One small query per window.** The previous snapshot is one primary-key seek
  (`max(ts)` below the latest, a single bound). The trends query (run for
  the last hour, 24 hours and 7 days, each with its own start) walks `pair`
  with a `CROSS JOIN` on the latest point (as in §3) and only primary-key
  lookups per pair: the latest point, kept only when it is newer than the
  window's start (with the step model no other pair can have moved), and
  the median at the start. A unit test checks the plans have no
  scan of `price_point` or `snapshot`. Every `ts` range has a single lower
  bound (`/history` likewise): given two, SQLite seeks to one and filters on
  the other, and seeking to the model start walked the whole history before
  the window (1.5 s for 300 pairs of two years). Tests time both endpoints
  with a long history before the window against none, and fail on a query
  that walks the history. After a gap the trends query is skipped.
- **Caching** as `/history` (`ETag` per snapshot, a 304 costs the two
  snapshot index lookups, `Vary: Origin`, CORS, Workers Caching), but with
  `Cache-Control: public, max-age=300, stale-while-revalidate=60`, so a new
  snapshot reaches the rows within minutes. The URL takes no query string
  (400), so cache-busting parameters can't force D1 reads, and the isolate
  keeps the latest answer in memory, so a cache miss (another origin, a new
  isolate) reads D1 at most once per snapshot per isolate.
- Size: ~30 bytes per pair that moved and window, before compression.

The client (`app/history-updates.ts`, formerly `app/price-trends.ts`) loads
the on-demand chunk `history-lazy` (fetch, validation, arrows,
schedule; with the new trades' client of ADR-034 since 2026-12) after the first
data load and starts the updates once. They run on the page's visibility
poller (`polling/visibility-poller.ts`, a check a minute, none while hidden),
through `history/snapshot-updates.ts`, which `/new-trades` shares:

- The first fetch is at once; the next at the expected time of the next
  snapshot, `to` + 1 hour + 22 minutes (snapshots are stamped with their hour
  and the workflow runs at :17; when the Worker has to start it at :40, the
  backoff below finds it), but never more than an hour away,
  `history/trends-schedule.ts`.
- All of this runs on the server's clock: each answer's `Date` header gives
  the offset to the client's clock, so a client clock that is off by hours
  neither keeps old arrows nor hides current ones. An edge-cached answer may
  carry the time it was made, off by at most its cache lifetime (6 minutes);
  without the header the client's clock is used.
- An unchanged answer (the same `to`, also on a 304) or a failure backs off
  10, 20, then 30 minutes at most. Requests revalidate (`cache: 'no-cache'`)
  so the browser's copy never hides a new snapshot.
- Trends whose snapshot is more than 2 hours old are dropped and the rows
  rendered again without them, e.g. when the tab was hidden or the job is
  late; showing the page checks this at once.
- An answer without `from` (the 7-day answer of an older Worker) is rejected.

The rows read a `Map` per window (`stores/trend-store.ts`): the last hour,
or the price change filter's window while it is on (then a new snapshot's
trends run the search again, as they decide which rows are listed); the
initial bundle grew
by 0.19 kB brotli for the first arrows and stays within the budget (ADR-021).
A failed fetch or an invalid answer leaves the rows without arrows until the
next try.

### 5c. New trades

`GET /new-trades` → `{ since, to, keys }`: the trades in stock that appeared
in the 24 hours up to the latest snapshot, keyed like the rows; cached like
`/trends`. The job records them in `trade_seen`, writing only the trades
that appeared or went. See ADR-034.

### 6. Retention

The Worker's Cron runs hourly (`40 * * * *`); retention runs only in the
03:xx UTC run, so its work stays bounded as before. It deletes points older than 730 days, except
the point that holds at the cutoff (the latest at or before it: it is the step
at the start of any retained window, and each pair's latest point when nothing
changed since), and old snapshots except each model's first (it marks where
the model starts). `price_point` has no index on `ts`, so a full scan would
read every row; each run handles one seventh of the pairs (the `pair_id` range
`(n × size, (n + 1) × size]`, ids start at 1; a primary-key range scan) and
the run does nothing until the oldest snapshot is older than the retention
period. The same run removes the pairs of its slice that vanished before the
cutoff and never came back (their latest point is a vanished marker older than
the cutoff, which is all that is left of them) together with that point, and
the pairs without any point; at most 1,000 pairs per run. `/trends` and the
job walk every pair, so pairs that no longer trade must not pile up; a pair
that trades again later is simply a new row. Both deletes find their pairs by
the primary key (a test checks the plans). The same run deletes the new trades'
rows of trades gone for more
than 30 days (ADR-034).

### 6b. Snapshot trigger

GitHub's schedules are best effort: runs come late or not at all, sometimes
for hours (in 2026-12 the first three hourly runs after the merge never
fired, while a manual run worked), and GitHub turns the schedules of a public
repository off after 60 days without activity. Without hourly snapshots the
history thins out and the row trends (§5b, at most 2 hours between
snapshots) disappear. So the history Worker is the reliable trigger and
GitHub's schedule the backup.

The Worker's Cron runs at :40, after the schedule (:17) had a fair chance
to run and finish (`workers/history/keep-alive.ts`):

1. Read the latest snapshot time (one indexed D1 read). When it is at or
   after the start of the current UTC hour (snapshots are stamped with their
   hour, §3) the hour is recorded: no GitHub request at all. This is the
   normal case.
2. Otherwise ask GitHub's REST API for the workflow's state:
   - `disabled_inactivity`: turn it on (`PUT …/enable`; a turned-off
     workflow can't be dispatched) and start a run.
   - `active`: list the latest 5 runs (`GET …/runs?per_page=5`; the
     `status` filter takes one value only, so one unfiltered request covers
     queued, waiting and in progress). When one of them is not `completed`,
     or one started in this hour (it ended without a snapshot: a failure,
     which shows in Actions and the failure mail; another run would only
     double it), do nothing. Else start a run (`workflow_dispatch` on `main`).
   - Anything else (`disabled_manually`): left alone; someone turned it off
     on purpose.

That is one D1 read an hour, plus 2–3 GitHub requests in an hour without a
snapshot, far from any rate limit. A non-2xx answer is logged
(`console.error`) and doesn't stop the retention; the next hour tries again.

Duplicate runs are harmless. When the schedule fires late after the Worker
started a run, both may run in the same hour: `concurrency: history-snapshot`
keeps them apart, and the second finds the hour's `snapshot` row and writes
nothing (§1). A run that starts in the next hour records the next hour.

It needs the Worker secret `GITHUB_DISPATCH_TOKEN` (a fine-grained token with
*Actions: read and write* on this repository) and the `GITHUB_REPOSITORY`
var; without the secret it does nothing. **The token expires** (the current
one around 2027-12): renew it before then (`npx wrangler secret put
GITHUB_DISPATCH_TOKEN` in `workers/history`). With an expired token every
hour without a snapshot logs a 401 and only GitHub's schedule remains.

Reusing the existing Cron (made hourly) instead of adding a second one keeps
the account at one of its five Cron Triggers. Until 2026-12 the Cron ran at
:20 and only acted after 3 hours without a snapshot and when GitHub had
turned the workflow off for inactivity; that left hours out whenever the
schedule simply didn't fire.

### 7. UI

The trade details dialog (already lazy) gets a `<section>` for single-cost
trades when `config.historyUrl` is set. While the history loads it is
`aria-busy` and keeps the chart's height (a CSS `min-height`), so the dialog
does not grow when the chart arrives. The chunk
`price-history-view` (lit-html SVG, ~2.3 kB gzip) loads with it and shows the
30-day step line of the median, this offer's price as a dashed line, low/high,
"updated" time and the 7-day trend ("▼ 12 % in 7 days", flat below 3 %; since
2026-12 also the row's 1-hour change in the heading and the 24-hour change). The
SVG has `role="img"` and an `aria-label`/`<title>` with the same numbers in
words. No data, a 4xx/5xx or a network error collapses the section (hidden);
the dialog is otherwise unaffected. `trendOf()` (`src/history/price-trend.ts`) is pure so
the watchlist can show trend arrows later. Initial bundle: +0.08 kB brotli.

**Trend arrows in the rows** (2026-12). The chart was only reachable through
the ℹ button, which only items with lore or enchantments have. Trades whose
pair moved at least 3 % since the previous hourly snapshot (§5b) show a small
button right after the result name with the change: ▼12% (green,
`--color-good-deal`) when the price fell, ▲4% (red, `--color-bad-deal`) when
it rose; steady pairs show nothing. The percentage is rounded like the
dialog's (tabular figures, no wrapping); on a phone it narrows the name,
which is cut off with an ellipsis, and the columns stay aligned. Its title
and accessible name say it in words ("Cheapest price down 12 % in the last hour –
show price history"); it is a real `<button>`, so it is focusable and works
with Enter. A click opens the trade details of the result side, like the ℹ
button (`app/trade-rows.ts`), never the map. The arrow sits only on the
offers at the pair's cheapest price (2026-12, "Cheapest, not median", §5b).
The details show the chart with
the same 1-hour change of the cheapest price beside the heading ("cheapest ▼ 12 % in 1 hour", taken from the
pair's trend) and a smaller line "Cheapest price: ▼ 6 % in 24 hours · …" with the 24-hour and 7-day changes, computed
in the chunk from the `/history` points (`trendOf()`). The history is fetched
with `at=<the row's snapshot>` (§5), so it is never behind the arrow, and the
heading never mixes snapshots (`hourChange()`): it shows the row's change
only when the history is of the same snapshot; when the history is newer (the
row trends follow within minutes) it reads the 1-hour change from the points
the same way, unless more than one skipped snapshot lies between; else none.
No arrows appear until `/trends` has answered, and none without `historyUrl`.

## Alternatives considered

- **Compute in a Worker Cron.** Not possible on Free (10 ms CPU). On Workers
  Paid the same pure modules could run in a Cron with `[limits] cpu_ms`; the
  D1 schema and the API stay the same, only the writer moves.
- **KV or R2 blobs per hour.** One blob per snapshot is cheap to write, but
  reading one item over 30 days means 720 reads; per-item files would mean
  ~2M writes a month.
- **Browser-only history** (extend the dashboard snapshots, which are gone
  now). Per device, only
  while a tab is open, and limited by `localStorage`.
- **A trend column in the table.** Takes a column on phones for a number most
  rows don't need; the arrow after the name (§7) shows the direction and opens
  the details. A precomputed trends file written by the snapshot job would
  save the Worker's D1 reads, but needs another write path; the in-memory and
  edge caches of §5b keep the reads to about one per snapshot.
- **A 7-day or 24-hour arrow** (the first versions). Slow moves put an arrow
  (often ▶ steady) on most rows and lag what a buyer sees now; the details
  still show both.
- **A fixed `to` − 1 hour.** With the step model it reads the same median,
  but can't tell a gap: after hours without a snapshot it would show the
  change over those hours as the last hour's.

## Consequences

- Hourly resolution at best; an hour without a snapshot (the schedule and the
  Worker's dispatch both failed) lowers it (the step semantics hide the gap).
  The UI shows when the data was last updated.
- A feed that fails validation fails the job and writes nothing; GitHub sends
  the workflow failure mail.
- About 5–15k changed rows a day (~150 MB a year), well within D1 Free.
- One of the account's five Cron Triggers is used (hourly).
- Optional but recommended: `cd workers/history && npx wrangler secret put GITHUB_DISPATCH_TOKEN`
  turns on the snapshot trigger (6b); renew the token before it expires.
- Setup: `npx wrangler d1 create pvc-history`, then set the repository
  variable `HISTORY_DATABASE_ID` and the secret `HISTORY_D1_TOKEN`. The deploy
  workflow writes the id into `workers/history/wrangler.toml` (which holds a
  placeholder) and applies the migrations before deploying.
- Tests never reach D1: the Worker and the job's SQL run against
  `tests/helpers/d1-stub.ts` (Node's built-in SQLite with the migrations), and
  the E2E tests mock `HISTORY_ROUTE_PATTERN`.
