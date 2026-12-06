# ADR-028: Real-user monitoring

## Status
**Implemented** - 2026-11. **Amended** 2026-12: the Privacy link, its dialog and
the opt-out were removed. The site is for its maintainer's own use, so there is
no visitor to inform; Do Not Track and Global Privacy Control still turn the
reports off. **Amended** 2026-12 (ADR-039): a failing rate limiter is logged
and falls back to a per-isolate cap; the Worker's requests go to Workers Logs.

## Context

The maintainers know how the app performs in the lab (Lighthouse, Playwright)
but not on players' devices: no Core Web Vitals, and JavaScript errors only show
up when someone reports them. Third-party RUM products set cookies or
identifiers, load their own scripts and are a privacy and CSP burden for a
community tool. The bundle budget is tight (ADR-021) and the Workers Free plan
has 100k requests per day for the whole account.

## Decision

### Client (`src/telemetry/`)

- **Error buffer** (`error-buffer.ts`, the only code in the initial bundle,
  +0.3 kB brotli): `error` and `unhandledrejection` listeners keep up to 10
  distinct errors (`RUM_BUFFER`) in memory, text cut at 600 characters. Nothing is
  sent from it, and nothing else loads without a `telemetryUrl` in the config.
  The buffer is installed before consent is known (the config and the
  privacy signals are read later); what it holds never leaves the page unless the
  session below allows it, and is dropped when it does not.
- **Session** (`session.ts`, lazy chunk, loaded after the first data load when
  the config has a `telemetryUrl`): decides with the
  pure `shouldCollect()` (`consent.ts`): no reports with
  `navigator.doNotTrack === '1'` or
  `navigator.globalPrivacyControl === true`. Otherwise errors are reported on
  every view and Core Web Vitals on a random 25 % of views (`RUM.VITALS_SAMPLE_RATE`).
  The reporter loads 2 s after the first data load if the view is sampled or
  already has an error, otherwise when the first error arrives.
- **Reporter** (`rum.ts`, lazy `rum` chunk; `web-vitals` is a separate lazy chunk
  that only sampled views load): measures LCP, INP, CLS, FCP and TTFB with
  [`web-vitals`](https://github.com/GoogleChrome/web-vitals). INP needs
  interaction grouping and bfcache handling, the kind of subtle code ADR-021 says
  not to own. It sends **one `navigator.sendBeacon`** per page view, when the page
  is hidden (`visibilitychange`) or on `pagehide`, to `<telemetryUrl>/collect`.
  `web-vitals` reports CLS and INP again every time the page is hidden, so
  `vitals-queue.ts` hands each vital out once; a restore from the back/forward
  cache is a new page view and reports again. Later hides only send new errors.
  The body is a `text/plain` Blob (CORS-safelisted: no preflight). Fallback:
  `fetch` with `keepalive`. Nothing is sent if there are no events. The reporter never
  reads `location.hash` or the search params (they hold the search, the cart
  and shared routes); it only reads `location.origin`, to tell the app's own stack
  frames from others.
- **Report** (`batch.ts`, pure): numbers, values from short lists, and scrubbed
  text, see the table. Error messages lose everything from the first quote
  (`'`, `"` or `` ` ``) to the last one as one span (quotes inside quoted text,
  such as JSON in a V8 message, must not end it early; an apostrophe between two
  letters is part of a word), a single unclosed quote and all after it, and URLs
  except their file name; they are cut at 160 characters. The source of an error is
  the file name, line and column of the first stack frame in the app's own origin,
  without path or query. Errors from other origins (extensions, injected scripts)
  are dropped, and so are rejections without a frame in our own code. The value of
  a rejection that is not an `Error` is never stored (only
  `non-Error rejection (<typeof>)`).
  Unquoted text cannot be scrubbed, so `throw new Error(...)` must not
  interpolate names unquoted (shop, item, owner or player names).

### Worker (`workers/telemetry`)

`POST /collect`: the `Origin` must be in `ALLOWED_ORIGINS` (else 403), the body at
most 16 kB (`Content-Length`, and the bytes actually read; else 413), a rate
limit of 10 reports per minute per visitor (`[[ratelimits]]` binding; the IP is
only the counter's key and is not stored; else 429; a failing limiter lets the
report through, but logs a warning to Workers Logs and caps the reports at 30 a
minute per isolate, ADR-039), and a hand-validated body (invalid events are dropped, an
invalid report is 400). Each event becomes one Workers Analytics Engine data point
(dataset `pvc_rum`, binding `RUM`), and the answer is 204 (also when the write
fails). `OPTIONS` answers 204 with the allow-listed origin echoed (`Vary: Origin`);
anything else on `/collect` is 405 with `Allow: POST, OPTIONS`, other paths 404. The Worker is self-contained (ADR-024): the limits that
must match the client are duplicated with a comment.

### Data inventory

| Field | Purpose | Why it is not personal |
|-------|---------|------------------------|
| `b` build id | Compare builds, find regressions | The content hash of the main chunk (`index-<hash>.js`), so it changes exactly when the code does; `dev` off a build |
| `d` `m`/`d` | Touch or other device | Two values |
| `c` connection | Slow-network context | `slow-2g`/`2g`/`3g`/`4g` or absent |
| `nav` navigation type | Tell reloads and bfcache from loads | One of six values |
| vital `n`, `v`, `r` | The measurements | Name, number, rating (`g`/`ni`/`p`) |
| error `k`, `m`, `src` | Find bugs | Kind, scrubbed message (≤ 160 chars), `file.js:line:col` |

Not sent: URL, hash, query, search or cart contents, shop, item, owner and player
names, user agent, language, screen size, cookies, any identifier or session id,
timestamps (the server's time of arrival is stored). No cookies or local storage
are written. The IP address is not stored.

### Storage and viewing

Workers Analytics Engine (Free plan: 100k data points per day, 3 months'
retention). KV was rejected (1,000 writes per day, no aggregation); D1 (shared
with ADR-029) is the fallback if Analytics Engine is not available on the
account. There is no public query endpoint. `npm run telemetry:report [days]`
(`scripts/telemetry-report.ts`, env `CLOUDFLARE_ACCOUNT_ID` and
`CF_ANALYTICS_TOKEN` with *Account Analytics: Read*) prints the p75 of each vital
per device and build, and the top errors. The same queries for `curl`:

```sql
SELECT blob2 AS metric, blob5 AS device, blob4 AS build,
       quantileWeighted(0.75)(double1, _sample_interval) AS p75,
       sum(_sample_interval) AS n
FROM pvc_rum WHERE blob1 = 'vital' AND blob4 != 'dev' AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY metric, device, build ORDER BY build DESC;

SELECT blob8 AS message, blob9 AS source, sum(_sample_interval) AS n
FROM pvc_rum WHERE blob1 = 'err' AND blob4 != 'dev' AND timestamp > NOW() - INTERVAL '1' DAY
GROUP BY message, source ORDER BY n DESC LIMIT 20;
```

Blobs: 1 type (`vital`/`err`), 2 name, 3 rating or error kind, 4 build, 5 device,
6 connection, 7 navigation, 8 message, 9 source. The dev server's builds are `dev`.

### Request budget

At most one beacon per sampled or failing page view (about 25 % of views plus
errors), against the account's 100k requests per day shared by all Workers.

## Alternatives

- **A third-party RUM service**: cookies or identifiers, another origin in the
  CSP, a script we do not control.
- **KV or D1 for storage**: no aggregation (KV) or more setup (D1) than the
  Analytics Engine, which has `quantileWeighted`.
- **Hand-rolled INP**: subtle and easy to get wrong; `web-vitals` is 3 kB and lazy.
- **Reporting from the initial bundle**: the budget (ADR-021) allows the error
  buffer only.

## Consequences

- Initial bundle +0.3 kB brotli; the session chunk (0.7 kB) loads for every
  view with a `telemetryUrl`, the reporter (1.6 kB) and `web-vitals` (3.2 kB) only
  for sampled or failing views without Do Not Track or Global Privacy Control.
- Ad blockers that block the Worker's host silently drop the reports; the data
  is advisory.
- The Origin check and CORS only stop other *sites*; anything can still `curl` the
  Worker. The rate limit, the size cap and the validation bound the damage.
- The dev server and `localhost` send reports with the build id `dev`, but the
  production Worker only accepts the site's origin (`ALLOWED_ORIGINS` in
  `wrangler.toml`): Lighthouse CI and local previews serve the production build
  on `localhost` and would otherwise count as real users. To test the Worker
  locally, `npx wrangler dev --env dev` (in `workers/telemetry`) accepts
  `http://localhost:5173` and `:4173`, with a dataset of its own
  (`pvc_rum_dev`).
