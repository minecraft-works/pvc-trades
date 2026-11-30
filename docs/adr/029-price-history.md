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
| Cron Triggers | 5 per account | One is enough (retention) |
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
  `concurrency: history-snapshot` keeps runs from overlapping. `--dry-run`
  computes the summary without credentials and writes nothing.
- **Worker** `workers/history` (`pvc-history`): read-only API plus a daily
  retention Cron. It never parses shop data, so it stays far below 10 ms.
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
pairs, changed)`.

- A point holds from its `ts` (hour-aligned unix seconds) until the next point
  of the same pair. Missed runs only lower the resolution.
- `diffSnapshot` (`src/valuation/history-diff.ts`) writes a row only for new
  pairs, a median that moved more than 0.5 %, a changed minimum, offer or shop
  count, and vanished pairs (`median` NULL, `offers` 0). Stock is ignored: it
  changes with every purchase.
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
  `ETag: "<latest snapshot ts>-<model>"` (304 on match), `Cache-Control:
  public, max-age=900, stale-while-revalidate=3600`, and the response is put in
  the edge cache under the normalised URL, so repeat requests skip D1.
- CORS: the request's `Origin` is echoed only when it is in `ALLOWED_ORIGINS`
  (`wrangler.toml`), always with `Vary: Origin`.

### 6. Retention

The Worker's Cron (`20 3 * * *`) deletes points older than 730 days, except
each pair's latest point (it still holds), and old snapshots except each
model's first (it marks where the model starts). `price_point` has no index on
`ts`, so a full scan would read every row; each run handles one seventh of the
pairs (a `pair_id` range, a primary-key range scan) and the run does nothing
until the oldest snapshot is older than the retention period.

### 7. UI

The trade details dialog (already lazy) gets a hidden `<section>` for
single-cost trades when `config.historyUrl` is set. The chunk
`price-history-view` (lit-html SVG, ~2.3 kB gzip) loads with it and shows the
30-day step line of the median, this offer's price as a dashed line, low/high,
"updated" time and the 7-day trend ("▼ 12 % in 7 days", flat below 3 %). The
SVG has `role="img"` and an `aria-label`/`<title>` with the same numbers in
words. No data, a 4xx/5xx or a network error keeps the section hidden; the
dialog is unaffected. `trendOf()` (`src/history/price-trend.ts`) is pure so
the watchlist can show trend arrows later. Initial bundle: +0.08 kB brotli.

## Alternatives considered

- **Compute in a Worker Cron.** Not possible on Free (10 ms CPU). On Workers
  Paid the same pure modules could run in a Cron with `[limits] cpu_ms`; the
  D1 schema and the API stay the same, only the writer moves.
- **KV or R2 blobs per hour.** One blob per snapshot is cheap to write, but
  reading one item over 30 days means 720 reads; per-item files would mean
  ~2M writes a month.
- **Browser-only history** (extend the dashboard snapshots). Per device, only
  while a tab is open, and limited by `localStorage`.
- **A trend column in the table.** Needs a bulk endpoint (~90 kB); a
  precomputed `/trends` file from the snapshot job is a possible follow-up.

## Consequences

- Hourly resolution at best; a delayed or skipped Actions run lowers it (the
  step semantics hide the gap). The UI shows when the data was last updated.
- A feed that fails validation fails the job and writes nothing; GitHub sends
  the workflow failure mail.
- About 5–15k changed rows a day (~150 MB a year), well within D1 Free.
- One of the account's five Cron Triggers is used.
- Setup: `npx wrangler d1 create pvc-history`, then set the repository
  variable `HISTORY_DATABASE_ID` and the secret `HISTORY_D1_TOKEN`. The deploy
  workflow writes the id into `workers/history/wrangler.toml` (which holds a
  placeholder) and applies the migrations before deploying.
- Tests never reach D1: the Worker and the job's SQL run against
  `tests/helpers/d1-stub.ts` (Node's built-in SQLite with the migrations), and
  the E2E tests mock `HISTORY_ROUTE_PATTERN`.
