# ADR-054: Usage monitoring against the Free plan

## Status
**Implemented** - 2026-12

## Context

Everything server-side runs on the Cloudflare Workers Free plan: five
Workers, the sync Worker's Durable Objects, the history D1 database and the
shops Worker's KV namespace. Its limits are per account and per UTC day, and
past one Cloudflare refuses the requests until 00:00 UTC:

- all Workers together get 100k requests a day, cache hits included (Workers
  Caching answers without running the Worker but still counts, ADR-040). The
  shop data poll alone costs 1,440 requests per open tab a day, and the
  players stream's reconnects ~120 per navigating tab an hour;
- Durable Objects get their own 100k requests a day, and every incoming
  WebSocket message counts: a mod's presence is up to four a second
  (ADR-045 section 5). Cloudflare bills them 20 to 1; whether the Free
  plan's daily limit does is not stated;
- D1 gets 5M rows read and 100k rows written a day, 5 GB in all and 500 MB
  per database; KV 100k reads and 1,000 writes, deletes and lists a day.

Nothing told the owner how close a day came. The first sign would have been
sync, the shop data or map art failing for everyone.

## Decision

### 1. A daily report in GitHub Actions

`.github/workflows/usage-report.yml` runs every day at 06:23 UTC (and by
hand, for any day) `npm run usage:report` (`scripts/usage-report.ts`). It
reads the previous UTC day from the GraphQL Analytics API and writes a table
of every metric, its Free plan limit and the share used to the run's step
summary, plus the Workers requests per script. It runs outside Cloudflare, so
it costs no Workers requests.

| Metric | Dataset and field | Free plan limit |
|--------|-------------------|-----------------|
| Workers requests (and per script) | `workersInvocationsAdaptive` `sum.requests` by `scriptName` | 100,000 a day |
| Durable Objects requests | `durableObjectsInvocationsAdaptiveGroups` `sum.requests` (includes the incoming messages of hibernated WebSockets) | 100,000 a day |
| Durable Objects incoming WebSocket messages | `durableObjectsPeriodicGroups` `sum.inboundWebsocketMsgCount` | none (context for ADR-045's presence rate) |
| Durable Objects duration | `durableObjectsPeriodicGroups` `sum.duration` (GB-s) | 13,000 GB-s a day |
| Durable Objects rows read, written | `durableObjectsPeriodicGroups` `sum.rowsRead`, `sum.rowsWritten` | 5M, 100k a day |
| Durable Objects storage | `durableObjectsStorageGroups` `max.storedBytes` | 5 GB |
| D1 rows read, written | `d1AnalyticsAdaptiveGroups` `sum.rowsRead`, `sum.rowsWritten` | 5M, 100k a day |
| D1 storage, largest database | `d1StorageAdaptiveGroups` `max.databaseSizeBytes` by `databaseId` | 5 GB, 500 MB |
| KV reads, writes, deletes, lists | `kvOperationsAdaptiveGroups` `sum.requests` by `actionType` | 100k, 1k, 1k, 1k a day |
| KV storage | `kvStorageAdaptiveGroups` `max.byteCount` by `namespaceId` | 1 GB |

Every dataset is filtered with `date_geq`/`date_leq` on the one day and
read with its own query (`scripts/usage-report/usage-query.ts`): a dataset
the token may not read, or a field Cloudflare renames, shows as "not
measured" with the API's error and a warning, and the rest of the report
stands. The run fails only when no dataset could be read (a wrong account id
or token). Dataset and field names are those of Cloudflare's "Metrics and
analytics" pages for Workers, Durable Objects, D1 and KV, and the limits
those of their pricing and limits pages (2026-12); both are constants in
`scripts/usage-report/`, to change when Cloudflare changes them.

Durable Object requests are shown as measured: an incoming WebSocket
message counts as one. If the Free plan's limit applies the 20 to 1 of
billing, the share overstates, which is the safe side.

### 2. An issue above 60 %

When any metric is above 60 % of its limit, the workflow opens an issue
labelled `usage` ("Cloudflare usage above 60 % of a Free plan limit") with
the metrics over the line, a link to the run and the whole day's table, or
comments the same on the open one. Closing it is the owner's call once the
cause is fixed; the next day above the line opens a new one. 60 % leaves room
for a busier day before the limit, and a day's report arrives the morning
after, so the issue is an early warning, not a guard.

What to look at when it opens: the per-script requests (shop data polling,
`dataRefreshMs`; the players stream and its fallback polling,
`squaremap.playerRefreshMs`), the WebSocket messages (the mod's presence
rate, ADR-045), D1 rows read (the map art index, ADR-049 section 12) and the
KV writes (the reported shops' publishing interval, ADR-048).

### 3. Secrets and permissions

The same two secrets as `npm run telemetry:report`: `CLOUDFLARE_ACCOUNT_ID`
and `CF_ANALYTICS_TOKEN`, an API token with only **Account Analytics: Read**,
as repository secrets. Without them the workflow says so in a notice and
passes (as the other Cloudflare workflows do). The job may read the
repository and write issues (`contents: read`, `issues: write`), nothing
else; its actions are pinned by commit SHA. Locally:
`CLOUDFLARE_ACCOUNT_ID=… CF_ANALYTICS_TOKEN=… npm run usage:report [-- YYYY-MM-DD]`.

## Alternatives

- **Cloudflare's own notifications**: its usage notifications are about
  billing on paid plans; the docs show none for the Free plan's daily limits.
- **A cron trigger in a Worker**: it would spend the Workers requests it
  watches, need an analytics token as a Worker secret, and still need
  somewhere to raise the alarm; GitHub has the issue tracker.
- **Hourly runs**: a limit is per day and the share grows slowly; daily is
  one run and eight GraphQL queries a day, within the Analytics API's rate
  limits by far.
- **One GraphQL query for every dataset**: fewer requests, but one unknown
  field fails the whole query.

## Consequences

- The owner sees each day's usage in Actions and gets an issue before a limit
  is near, which is the data the decision on the mod's presence rate
  (ADR-045 section 5) waits for.
- The report lags a day and can't stop a spike within a day; the Workers'
  own rate limits and caching (ADR-040) remain the guard.
- The dataset names were taken from the docs, not from a live query: the
  first run shows any that don't answer under "Not measured".
