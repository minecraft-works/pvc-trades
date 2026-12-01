# ADR-029: Price History

## Status
**Implemented** - 2026-11

## Context

The shop feed is a snapshot: it has no timestamps and no history. The
dashboard keeps about 30 hours of snapshots in the browser (`STORAGE_KEYS.SNAPSHOT`),
which is per device and too short to say whether a price is high for the
item. Players asked "is 14 diamonds for an Elytra a lot right now, or should
I wait?".

The data is hosted on Cloudflare **Workers Free**, shared by all Workers of
the account:

| Limit | Value | Consequence |
|---|---|---|
| CPU per request / per Cron run | 10 ms | Parsing the ~2–3 MB feed alone takes longer: no Worker may valuate shop data |
| Requests | 100k/day per account | The history API must be cheap and cacheable |
| Cron Triggers | 5 per account | One is enough (hourly: retention and the workflow keep-alive) |
| D1 | 5 GB, 5M rows read/day, 100k rows written/day | Write only what changed; bound full scans |

## Decision

### 1. Compute in GitHub Actions, store in D1, serve from a read-only Worker

- **Snapshot job** (`scripts/history-snapshot.ts`, workflow
  `.github/workflows/history-snapshot.yml`, hourly at :17): Node + tsx imports
  the app's own valuation code, fetches the configured `dataUrl`, summarises
  the market and writes the changed rows to D1 over the D1 HTTP API
  (`scripts/history/d1-client.ts`). Secrets `CLOUDFLARE_ACCOUNT_ID` and
  `HISTORY_D1_TOKEN` (a token with *D1: Edit* only), variable
  `HISTORY_DATABASE_ID`. Without them the workflow is skipped, not failed.
  So is a run before the "Deploy Workers" workflow has applied the
  migrations: the job finds no tables (`missingTables()`) and ends with a
  `::notice::` instead of failing every hour.
  `concurrency: history-snapshot` keeps runs from overlapping. `--dry-run`
  computes the summary without credentials and writes nothing.
- **Worker** `workers/history` (`pvc-history`): read-only API plus an hourly
  Cron (daily retention, and the workflow keep-alive below). It never parses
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

Aggregated public prices only: no owners, shop names or coordinates.

### 3. Data model: change-only step series

`workers/history/migrations/0001_init.sql`: `pair(id, item, currency)`,
`price_point(pair_id, ts, median, min, offers, shops)` (`WITHOUT ROWID`,
primary key `(pair_id, ts)`, no other index) and `snapshot(ts, model, trades,
pairs, changed)`. `0002_snapshot_model_index.sql` adds `snapshot(model, ts)`,
so the Worker finds the first and latest snapshot of a model with two index
lookups instead of scanning the snapshots on every uncached request.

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
  (`json_each`, `->>`); a rerun in the same hour is a no-op (`INSERT OR IGNORE`).
- More than 20,000 changed rows fails the run without writing, to protect the
  write quota.

### 4. Versioning

`HISTORY_MODEL_VERSION` (`src/constants.ts`, a copy in the Worker) is stored
with every snapshot. When the base units or the valuation change, bump it
together with `STORAGE_KEYS.SNAPSHOT` (ADR-018): the next run writes every pair
(a keyframe) and the API only returns points from the first snapshot of the
current model on. The history restarts; older medians are not comparable.

### 5. API

`GET /history?item=<name>&currency=<name>&days=<n>` →
`{ item, currency, from, to, points: [[ts, median|null, min|null, offers, shops], …] }`,
including the point that holds at the window start. Without `currency`:
`{ item, from, to, series: [{ currency, points }] }` for the three currencies
with the most offers now (for a later watchlist trend).

- Names are trimmed and lowercased, at most 128 characters; `days` snaps to
  7, 30, 90 or 365; anything else is a 400. Only GET and OPTIONS.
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
  (`wrangler.toml`), always with `Vary: Origin`.

### 5b. Trends of all pairs

`GET /trends` → `{ to, trends: { "<item>|<currency>": <change in percent> } }`
(`workers/history/trends.ts`): the 7-day trend of every pair that has one,
for the trend arrows in the trade rows. Keys are the lowercase valuation
names joined like the client's `getPairKey()`, so a row finds its pair with
one map lookup; a flat object is the compact shape (gzip and brotli take out
the repeated currency names, and it needs no nesting to look up).

- **Same definition as the chart.** `trendOf()` over what `/history?days=30`
  returns, with `minShops` 2 (the default `analysis.minIndependentShopsPerItem`
  in `public/config.json`, a constant in the Worker): the median at the latest
  snapshot (with at least 2 independent shops) against the median that held
  7 days earlier, both in the current model; none when either is missing or
  the 30-day window holds fewer than two medians. A unit test checks the two
  agree pair by pair. Pairs without a trend are left out.
- **Truncated, not rounded:** the change is sent truncated toward zero to one
  decimal (`-12.37` → `-12.3`). The client reads it like the dialog: flat
  below 3 % (`PRICE_TRENDS.FLAT_PCT`) and `Math.round(|x|)` for the label;
  truncation keeps both decisions equal to the exact value, rounding would
  not (2.96 would become 3.0).
- **One query**, walking `pair` with a `CROSS JOIN` on the latest point (as
  in §3) and only primary-key lookups per pair: the latest point, the median
  at the trend's start, and an `EXISTS` for a second median in the window. A
  unit test checks the plan has no scan of `price_point`. About five rows
  read per pair. Every `ts` range has a single lower bound (`max()` of the
  model start and the window's step; `/history` likewise): given two, SQLite
  seeks to one and filters on the other, and seeking to the model start walked
  the whole history before the window (1.5 s for 300 pairs of two years).
  Tests time both endpoints with a long history before the window against
  none.
- **Caching** as `/history`: `ETag` per snapshot (a 304 costs the two
  snapshot index lookups), the same `Cache-Control`, `Vary: Origin`, CORS,
  Workers Caching. The URL takes no query string (400), so cache-busting
  parameters can't force D1 reads, and the isolate keeps the latest answer
  in memory, so a cache miss (another origin, a new isolate) reads D1 at most
  once per snapshot per isolate.
- Size: ~30 bytes per pair before compression.

The client (`app/price-trends.ts`) fetches it after the first data load and
again on a data refresh once the copy is an hour old, through the on-demand
chunk `trends-client` (fetch, zod/mini validation, arrows; ~0.5 kB gzip). The
rows only read a `Map` (`stores/trend-store.ts`); the initial bundle grew by
0.19 kB brotli. A failed fetch or an invalid answer leaves the rows without
arrows until the next try an hour later.

### 6. Retention

The Worker's Cron runs hourly (`20 * * * *`); retention runs only in the
03:xx UTC run, so its work stays bounded as before. It deletes points older than 730 days, except
the point that holds at the cutoff (the latest at or before it: it is the step
at the start of any retained window, and each pair's latest point when nothing
changed since), and old snapshots except each model's first (it marks where
the model starts). `price_point` has no index on `ts`, so a full scan would
read every row; each run handles one seventh of the pairs (the `pair_id` range
`(n × size, (n + 1) × size]`, ids start at 1; a primary-key range scan) and
the run does nothing until the oldest snapshot is older than the retention
period.

### 6b. Workflow keep-alive

GitHub turns off the schedules of a public repository after 60 days without
activity, and the history would silently stop. The same hourly Cron
(`workers/history/keep-alive.ts`) reads the latest snapshot time (one indexed
D1 read); when it is older than 3 hours it asks GitHub's REST API for the
workflow's state, and only when that is `disabled_inactivity` it turns the
workflow on again (`PUT …/enable`; a turned-off workflow can't be dispatched)
and starts a run (`workflow_dispatch` on `main`). A workflow that is on (its
runs may be failing: that shows in Actions and the failure mail) or that
someone turned off on purpose is left alone, so the keep-alive never doubles
failing runs. It needs the Worker secret `GITHUB_DISPATCH_TOKEN` (a
fine-grained token with *Actions: read and write* on this repository) and the
`GITHUB_REPOSITORY` var; without the secret it does nothing. A GitHub API
error is logged and doesn't stop the retention.

Reusing the existing Cron (made hourly) instead of adding a second one keeps
the account at one of its five Cron Triggers. A daily check would also work,
but would leave up to a day's gap after GitHub turns the schedule off.

### 7. UI

The trade details dialog (already lazy) gets a `<section>` for single-cost
trades when `config.historyUrl` is set. While the history loads it is
`aria-busy` and keeps the chart's height (a CSS `min-height`), so the dialog
does not grow when the chart arrives. The chunk
`price-history-view` (lit-html SVG, ~2.3 kB gzip) loads with it and shows the
30-day step line of the median, this offer's price as a dashed line, low/high,
"updated" time and the 7-day trend ("▼ 12 % in 7 days", flat below 3 %). The
SVG has `role="img"` and an `aria-label`/`<title>` with the same numbers in
words. No data, a 4xx/5xx or a network error collapses the section (hidden);
the dialog is otherwise unaffected. `trendOf()` (`src/history/price-trend.ts`) is pure so
the watchlist can show trend arrows later. Initial bundle: +0.08 kB brotli.

**Trend arrows in the rows** (2026-12). The chart was only reachable through
the ℹ button, which only items with lore or enchantments have. Trades whose
pair has a trend (§5b) show a small button right after the result name: ▼
(green, `--color-good-deal`) when the price fell, ▲ (red, `--color-bad-deal`)
when it rose, ▶ (muted) when it moved less than 3 %. Its title and
accessible name say it in words ("Price down 12 % in 7 days – show price
history"); it is a real `<button>`, so it is focusable and works with Enter.
A click opens the trade details of the result side, like the ℹ button
(`app/trade-rows.ts`), never the map; the details then show the chart. No
arrows appear until `/trends` has answered, and none without `historyUrl`.

## Alternatives considered

- **Compute in a Worker Cron.** Not possible on Free (10 ms CPU). On Workers
  Paid the same pure modules could run in a Cron with `[limits] cpu_ms`; the
  D1 schema and the API stay the same, only the writer moves.
- **KV or R2 blobs per hour.** One blob per snapshot is cheap to write, but
  reading one item over 30 days means 720 reads; per-item files would mean
  ~2M writes a month.
- **Browser-only history** (extend the dashboard snapshots). Per device, only
  while a tab is open, and limited by `localStorage`.
- **A trend column in the table.** Takes a column on phones for a number most
  rows don't need; the arrow after the name (§7) shows the direction and opens
  the details. A precomputed trends file written by the snapshot job would
  save the Worker's D1 reads, but needs another write path; the in-memory and
  edge caches of §5b keep the reads to about one per snapshot.

## Consequences

- Hourly resolution at best; a delayed or skipped Actions run lowers it (the
  step semantics hide the gap). The UI shows when the data was last updated.
- A feed that fails validation fails the job and writes nothing; GitHub sends
  the workflow failure mail.
- About 5–15k changed rows a day (~150 MB a year), well within D1 Free.
- One of the account's five Cron Triggers is used (hourly).
- Optional: `cd workers/history && npx wrangler secret put GITHUB_DISPATCH_TOKEN`
  turns on the workflow keep-alive (6b).
- Setup: `npx wrangler d1 create pvc-history`, then set the repository
  variable `HISTORY_DATABASE_ID` and the secret `HISTORY_D1_TOKEN`. The deploy
  workflow writes the id into `workers/history/wrangler.toml` (which holds a
  placeholder) and applies the migrations before deploying.
- Tests never reach D1: the Worker and the job's SQL run against
  `tests/helpers/d1-stub.ts` (Node's built-in SQLite with the migrations), and
  the E2E tests mock `HISTORY_ROUTE_PATTERN`.
