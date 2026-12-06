# ADR-034: New Trades in the Last 24 Hours

## Status
**Implemented** - 2026-12. **Updated** - 2026-12: the daily deals dashboard and
its browser snapshot are removed, and with them the local fallback (see
"The dashboard and the local fallback are removed" below).

## Context

The 🆕 highlight, the "New" filter and the dashboard's "🆕 New Trades"
section compared the current shop data with a snapshot in `localStorage`
(the dashboard baseline, about a day old, `STORAGE_KEYS.SNAPSHOT`). Players
reported that new trades "only show on a first visit and disappear on
refresh": the baseline is per browser, a reload within the hour keeps it but
a visit after a day replaces it, a second device or a cleared storage has
none (nothing is new on a first visit), and the service worker's stored copy
made trades that were merely newer than that copy look new.

Wanted: **the trades that appeared in the last 24 hours**, the same on every
device and after every reload, from the server-side history instead of the
browser cache.

The hourly snapshot job and the history Worker (ADR-029) already exist. The
D1 Free plan allows 100k rows written and 5M rows read a day; the price
history uses about 5–15k writes a day.

## Decision

### 1. Recording: `trade_seen`, written only for changes

`workers/history/migrations/0003_trade_seen.sql`:

```sql
CREATE TABLE trade_seen (
  key TEXT PRIMARY KEY,         -- getTradeKey(): the app's row identity
  first_seen INTEGER NOT NULL,  -- snapshot it appeared in; 0 = baseline, never new
  gone_at INTEGER               -- first snapshot without it; NULL while in stock
) WITHOUT ROWID;
CREATE INDEX trade_seen_present ON trade_seen(first_seen, gone_at) WHERE gone_at IS NULL;
CREATE TABLE trade_seen_state (id INTEGER PRIMARY KEY CHECK (id = 1), baseline_ts INTEGER NOT NULL);
```

The snapshot job (`scripts/history/trade-seen.ts`, called by `runSnapshot()`
before it writes the snapshot row, so a listed snapshot is complete) runs the
app's own shop data pipeline (`processShopPayload()`, ADR-032) on the
configured `dataUrl` (the shops Worker, admin shops included, ADR-024) and
takes `getTradeKey()` of every **in-stock** trade: exactly the keys of the
rows (`data-trade-key`). Out-of-stock trades are hidden in the app and do not
count; a sold-out trade "went", a restocked one "came back".

Each run reads the keys recorded as present (an index-only scan of the
partial index, ~5k rows) and writes only the difference, in chunks of 500
keys as one JSON parameter:

- **Appeared** (upsert): a new key gets `first_seen` = the snapshot time. A
  key that went is present again (`gone_at` NULL); it is **new again** when it
  was gone for 24 hours or more (`first_seen` reset), and keeps its first
  sighting after a shorter gap (a brief sell-out or a feed hiccup).
- **Went**: `gone_at` = the snapshot time.

**One run per hour.** The job follows the price history's rule (ADR-029 §1):
the first complete run of an hour wins, and a later run in that hour finds the
`snapshot` row and records nothing, the trades included, so `/new-trades` of a
served snapshot never changes. The trades are recorded before that row, so a
run that fails while recording them is completed by the next run, in the same
hour (the Worker's trigger at :40) or the next: appeared and went are computed
against the keys recorded as present, so whatever the failed run wrote counts
as present and the rest is written then (a trade it missed gets the hour of
the completing run as its first sighting).

**Seeding and re-keying.** When more than half of the in-stock trades appear
at once (`HISTORY_SNAPSHOT.MAX_NEW_SHARE`), or the model changed
(`HISTORY_MODEL_VERSION`, a keyframe), the appeared trades are recorded as
**baseline** (`first_seen` = 0): never new. That covers the first run (empty
table: every trade would look new on day one), a change of `getTradeKey()`
(bump `HISTORY_MODEL_VERSION`; the old keys go and age out), and a change of
the mapping rules that renames many items.

**A baseline survives a failed run.** Its keys go in several statements (500
keys each), each committing on its own, so a run that fails part-way (a D1
error, a rate limit, the job's timeout) would leave the next run seeing fewer
than half appear and record the rest as new: ~1,700 of ~4,700 trades right
after the migration. The job therefore writes `trade_seen_state` before the
first chunk and deletes it after the last; while the row is there, the next
run records whatever appears as baseline too and then clears it. A run that is
not a baseline needs no such note: its writes are idempotent, and a retry
finds what is left (a trade it missed gets the next hour as its first
sighting).

**A broken feed, or a smaller market.** A feed with fewer than half of the
recorded trades (`MIN_PRESENT_SHARE`) looks broken: nothing is written that
hour, so a half-empty feed neither marks thousands of trades gone nor brings
them back as a flap. The job then logs a `::warning::` with both counts. But
nothing else lowers the recorded count, so after a real shrink (a map reset,
the admin shops gone) tracking would stop for good while `/new-trades` keeps a
current `to` and an emptying list. So a smaller feed is accepted once it held
for `SHRINK_ACCEPT_RUNS` (3) snapshots in a row, judged by the in-stock counts
of the snapshot rows before (`snapshot.trades`, written every run, also when
the trades were skipped). A model change (a keyframe) is never skipped.

**Write volume.** An index entry is written with each row, so a change costs
about 2 rows. With 100–300 trades appearing or going per hour that is about
5–15k rows a day, on top of the price history: within the 100k/day quota.
A full re-keying writes ~4.7k × 2 × 2 ≈ 19k rows once. Reads: ~5k index
entries per run (~120k a day).

### 2. API: `GET /new-trades`

`workers/history/new-trades.ts` → `{ since, to, keys: [<trade key>, …] }`:
`to` is the latest snapshot of the current model (0 without one), `since` =
`to` − 24 hours; a key is listed when `since < first_seen ≤ to` and it is
still in stock. Sorted. One range of the covering partial index (a test checks
the query plan has no scan, and times it with 400k older or gone rows against
none). The upper bound leaves out a run that has not finished.

Caching as `/trends` (ADR-029 §5b): `ETag` per snapshot (304 without reading
the trades), `Cache-Control: public, max-age=300, stale-while-revalidate=60`,
`Vary: Origin`, CORS with `Date` exposed, Workers Caching, no query string
(400), the latest answer kept in the isolate's memory, only GET and OPTIONS.

Size: trade keys are ~51 bytes; ~300 new trades a day are ~16 KB of JSON,
~3–4 KB compressed. Keys hold shop coordinates and item names, which the
public shop feed already publishes; no owner names.

**Retention:** the daily retention run (03:xx UTC) deletes trades gone for
more than 30 days, at most 10,000 per run. A trade back after that is simply
new again. Migration `0004_trade_seen_gone_index.sql` adds the partial index
`trade_seen_gone(gone_at) WHERE gone_at IS NOT NULL` for this delete (2026-12
review). Without it the delete scanned the whole table, which holds a month of
churn (tens of thousands of rows, not the few thousand first assumed) next to the
trades in stock. The index costs one entry when a trade goes and one when its
row is deleted (a few thousand writes a day, within the quota above); a trade
in stock has none, like `trade_seen_present`. A test checks the plan seeks it.

### 3. Client

`data-loader/new-trade-keys.ts` (pure) holds the one set the 🆕 rows and the
"New (24 h)" filter read:

> (server keys) ∪ trades that appeared in this visit

- **Server keys**: `app/history-updates.ts` loads the chunk `history-lazy`
  (with the trend arrows' client, ADR-029) after the first data load when
  `historyUrl` is set. `history/new-trades-client.ts` fetches `/new-trades`
  at once and again soon after each hourly snapshot, on the same schedule,
  server clock and visibility handling as `/trends`
  (`history/snapshot-updates.ts`, `trends-schedule.ts`). Each new answer
  replaces the server keys and renders the rows again.
- **Appeared in this visit**: trades a minute refresh adds, so a trade that
  appears between hourly snapshots is highlighted at once. Not after a
  refresh that replaces the service worker's stored copy: those trades are
  only newer than that copy. Each keeps the time it appeared (client clock)
  and is dropped once a server answer covers it: when it appeared at least
  one snapshot interval before the answer's `to` (on the server's clock, from
  the `Date` header), the job had seen it, so the server's list decides from
  then on (and drops it after its 24 hours, or if it sold out). In any case
  it is dropped 24 hours after it appeared (`NEW_TRADES.MAX_AGE_MS`), so a tab
  or installed app open for days never keeps it new; every refresh, also an
  unchanged one, checks this and renders the rows again when one dropped.
- **No local fallback** (changed 2026-12): the first version fell back to the
  trades missing from the dashboard's baseline snapshot when there was no
  `historyUrl` (dev, forks), until the first answer, while `/new-trades`
  failed, for an empty history (`to` 0) and once the latest answer was more
  than 6 hours old (`TRENDS_SCHEDULE.NEW_TRADES_MAX_AGE_MS`: the job had
  stopped). Now the server keys are empty in all those cases, so only the
  trades that appeared in this visit are new, and they stop being new after
  24 hours as always.

Labels: filter pill "New (24 h)", menu "New in the last 24 hours", title
"Trades that appeared in the last 24 hours"; the URL keeps `filters=new`.

**A filter, not a dashboard section** (2026-12). The first version also
listed the new trades on the dashboard ("🆕 New in the last 24 hours (N)",
with a "Show all new trades" button that turned the filter on). It was
removed: the filter in the Buying menu already shows them, with the search,
sorting and other filters, and the 🆕 highlight marks them in any list.

**The dashboard and the local fallback are removed** (2026-12). The daily
deals dashboard was the last thing that kept the browser snapshot
(`STORAGE_KEYS.SNAPSHOT`, up to ~30 hours of snapshots, a few MB of
`localStorage`), and what it showed has better homes: price drops are the
"Price change › dropped" filter (server-side history, any window, any
device), the watchlist hits are the watchlist with its alerts, and the new
trades are the "New (24 h)" filter. Without the dashboard nothing writes the
snapshot, so the local fallback could not work any more: keeping it would
have meant keeping the snapshot store and a save on every load, for the one
case that the history Worker is missing or down. The trade-off: in that case
a returning visitor sees only the trades that appear while the page is open,
not those since the last visit. Gone: `src/dashboard/`, the snapshot store
and its schemas (`snapshot-types.ts`), `app/dashboard-setup.ts`, the banner
and the 📊 button, `DASHBOARD` and `STORAGE_KEYS.SNAPSHOT*`, and the
tracker's dashboard steps (`startup-tracker.ts` keeps only `whenFresh()`,
which cart links still use, ADR-026). `stores/obsolete-storage.ts` deletes
the `shop-trades-snapshot*` keys on every load.

**Bundle.** While the dashboard existed it loaded on demand
(`app/dashboard-setup.ts`), which took the initial bundle from 57.85 to
56.0 kB brotli and paid for the new code. Removing it took the initial chunk
from 66.6 to 66.25 kB gzip (57.06 to 56.8 kB brotli): the dashboard's code was
already in a lazy chunk, so only its wiring, the snapshot schemas and the
tracker's steps left the initial bundle. The fetching and parsing of
`/new-trades` are in the `history-lazy` chunk.

## Alternatives considered

- **Keep the browser's comparison, but sync the baseline**: still per
  device, and nothing to compare with on a first visit.
- **Rewrite every trade each hour** (`last_seen`): ~4.7k rows an hour,
  ~113k a day plus index entries: beyond the write quota on its own.
- **Diff inside SQL** (send all current keys, let SQLite find the
  difference): needs the current keys in a temporary table each run, i.e. as
  many writes as trades; reading the present keys once is cheap instead.
- **A sliding `first_seen` on every return**: a trade that sells out for an
  hour would show as new again each time; the 24-hour rule keeps restocks of
  known offers quiet.
- **Group the keys by shop** in the answer: a little smaller before
  compression, about the same after; the flat list needs no client code to
  unpack.

## Consequences

- New trades are the same on every device and after a reload; a trade stays
  new for 24 hours after the snapshot that first saw it (up to an hour more
  for one that appeared during the visit).
- The first run after deploying records everything as baseline: no trade is
  new until the second hourly run. If a baseline run fails part-way, the run
  that finishes it also records that hour's real newcomers as baseline.
- After a real shrink of the market, new trades are not recorded for the two
  hourly runs before it is accepted.
- Without the history Worker, only trades that appear while the page is open
  are new (the browser's comparison with an earlier visit is gone).
- Deploy: migration 0003 must be applied before the job records trades; the
  "Deploy Workers" workflow applies the migrations of the history Worker
  before deploying it. Until then the job records the prices only (a
  `::notice::`).
