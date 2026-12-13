# ADR-032: Shop Data Processing in a Web Worker

## Status
**Implemented** - 2026-12. The dashboard it mentions was removed later (ADR-034); the measurements below are from when it existed.

## Context

Every load and every changed refresh (default every 60 s) turns the shop feed
(~1 200 shops, ~7 000 trades, ~1.9 MB JSON) into trades, prices and deal
percentages. All of it ran on the main thread, in the same task as the
dashboard and the first search, so the page could not scroll, type or paint
until it finished.

We measured before deciding. Setup: a `--mode e2e` build served by
`vite preview`, Playwright Chromium with a 412 × 915 viewport, CDP CPU
throttling 4× (a mid-range phone), the live feed saved with
`npm run fetch-data`, and a measurement script outside the app that collected
long tasks and long animation frames and sampled the main thread with the CDP
profiler (unminified build for function names). Nothing was instrumented in
production code. A "changed refresh" is `refreshShopData()` after one price
in the feed changed, so it does all the work.

Main-thread cost per stage, before (ms at 4×, ranges over runs):

| Stage | Initial load | Changed refresh |
|-------|-------------:|----------------:|
| `JSON.parse` | 19–29 | 19–29 |
| zod `safeParse` (shop data) | 64–98 | 41–65 |
| `processShops` (`processTrade` + `getTradeKey` per trade) | 402–526 | 346–379 |
| `buildValuation` | 159–220 | 82–91 |
| Deviations (lazy, during dashboard and sorting) | 288–390 | 187–196 |
| Dashboard (`showDashboard`, incl. `getTradeKey` for the snapshot) | 424–636 | – |
| First search + render (incl. sorting by deviation) | 341–509 | 279–450 |
| **Longest task** | **1 668–2 834** | **953–2 147** |

The whole pipeline ran in one task, so every stage above added to a single long
task of 1–3 s on load and 1–2 s on each changed refresh (the spread is load on
the shared test machine; interleaved runs are compared below). Parsing,
validating, processing and valuation alone were far above the 50 ms long-task
threshold, so the pipeline moves off the main thread.

## Decision

### 1. A module worker runs the pipeline

`src/data-loader/shop-pipeline.ts` (pure, shared) parses, validates
(`ShopDataSchema.safeParse`), processes every recipe (`processTrade`),
computes each trade's key, builds the valuation and every trade's deviation.
`src/data-loader/shop-data.worker.ts` runs it in a module worker;
`src/data-loader/shop-processor.ts` starts the worker when the data loader is
created (its script loads while the shop data downloads) and keeps it for the
refreshes. The worker receives the page's config, core blocks, block
conversions and mapping rules in a `settings` message (the pipeline reads no
store, it is given them): once, and again only when one of them is replaced (compared by identity).
It keeps the latest and uses them for the requests that follow; messages arrive
in the order they were sent, so a request never runs on older settings.

### 2. The page keeps fetching

Fetching is not main-thread work, so `fetchShopPayload()` stays on the page and
only the response body is posted to the worker. That keeps the PWA data
strategy (service worker, `X-PVC-Stored-At`, offline state), the ETag /
Last-Modified validator and unchanged-body shortcuts (no worker round trip for
an unchanged feed), the abort signal, `refreshShopData()` and its in-flight
reuse, and the `page.route` mocks in the tests exactly as they were. The
search (and with it the watchlist price-alert check) still runs after every
change.

### 3. Plain data across, valuation restored

Everything posted is structured-cloneable: trades, their keys, the
valuation's price tables (`PriceTables`: pair prices and item values, both
`Map`s) and the deviations. `restoreValuation()`
(`src/valuation/valuation-model.ts`) rebuilds the currency graph and
`getValue()` from the tables (≈ 10–25 ms at 4×; since 2026-12 only when the
exchange rates dialog opens, ADR-021 item 11); `buildValuation()`
(`src/valuation/valuation.ts`) and the code it needs are no longer in the
initial bundle. The deviation calculator starts with the worker's results
(`createDeviationCalculator(valuation, known)`), and `rememberTradeKeys()`
lets `getTradeKey()` return the worker's keys for those trade objects instead
of hashing again (the dashboard snapshot did that for every trade).

### 4. Trades in parts

Reading (deserialising) one message with all trades took 120–200 ms at 4×, a
long task of its own. The worker sends the trades in messages of
`SHOP_WORKER.TRADES_PER_MESSAGE` (1 000) and then the prices
(`src/data-loader/shop-worker-protocol.ts`); each message is read in its own
task, below 50 ms. The worker makes and posts one message at a time, so it
never holds the result and all its parts together.

### 5. Trusted Types and CSP

The page requires Trusted Types for scripts, and `new Worker(url)` is a
script-URL sink. Like the service worker (ADR-026), the worker URL goes
through a policy of its own, `shop-data-worker`, that passes only that URL;
the CSP lists it in `trusted-types`, and `worker-src 'self'` already allows the
script. Because a Trusted Types policy needs a string, the worker is imported
with Vite's `?worker&url` instead of `new Worker(new URL(…, import.meta.url))`.
The worker is a separate bundle in `dist/assets/`, so the service worker
precaches it.

### 6. Main-thread fallback

Without `Worker`, when the policy or constructor throws, or when the worker
fires `error`/`messageerror` (script blocked or missing), the processor runs
the same pipeline on the main thread, loaded on demand
(`shop-pipeline-*.js`), and stays there. The same happens when a worker stays
silent (its script request hangs): each request has a time limit of its own,
`SHOP_WORKER.PROCESS_TIMEOUT_MS` (15 s), and only that limit counts as a worker
failure. The caller's signal (a refresh's poll signal, whose
`DATA_REFRESH.FETCH_TIMEOUT_MS` also covers the download) only gives up that
request, so a slow download can't turn the worker off for the session.
Invalid JSON is an error from the
worker, not a worker failure, and fails the load or refresh as before.

## Results

Same session, interleaved runs, minified `--mode e2e` builds (ms):

| Measure | Before | After |
|---------|-------:|------:|
| Longest task, initial load, 4× | 2 637–2 842 | 640–669 |
| Total blocking time, initial load, 4× | 2 775–2 914 | 658–816 |
| Longest task, changed refresh, 4× | 1 966–2 147 | 227–264 |
| First trade row visible, 1× | 455–588 | 432–548 |
| Longest task, initial load, 1× | 328–436 | 98–114 |
| Longest task, changed refresh, 1× | 298–326 | none > 50 |

What remains in the initial-load task at 4× is UI work: the first search and
virtual-list render (≈ 400 ms, of which ≈ 140 ms is the forced layout in
`measureRowHeight`), the dashboard (≈ 90 ms) and applying the data (≈ 65 ms).
On a refresh: the search and render (≈ 140 ms) and applying the data (≈ 40 ms).

CDP CPU throttling slows the page's main thread but not the worker, so the 4×
runs show the worker's compute (≈ 170–190 ms unthrottled) at desktop speed.
On a phone it takes about as long as it did on the main thread, so the time to
the first rows stays about the same as before (the 1× runs, where neither is
throttled, show that); the gain is that the page stays responsive meanwhile.

Bundle: the initial bundle shrank from 57.66 to 57.06 kB (brotli); the worker
is 46 kB (minified) and the fallback chunk 5 kB, both loaded outside the
initial bundle.

## Consequences

- Shop data processing no longer blocks input or painting, on load or refresh.
- One more bundle to precache and a message protocol to keep in sync; the
  protocol types live in one module and both sides import them.
- The pipeline reads no store (since 2026-12): it is given `PipelineSettings`
  (the valuation settings of `valuation/valuation-settings.ts` and the mapping
  rules), which the page builds from its stores and sends in the settings
  message; the worker keeps them, and the pipeline passes their block
  conversions to the item identity helpers (since 2026-12 there is no
  per-thread table). Anything new the pipeline needs from the page goes in
  `PipelineSettings` too.
- The first search/render and the dashboard are the next main-thread costs on
  load (not part of this decision).
- Tests: `src/data-loader/shop-pipeline.test.ts` and
  `shop-worker-protocol.test.ts` (unit), `tests/shop-data-worker.spec.ts`
  (worker used; main-thread fallback without `Worker`).
