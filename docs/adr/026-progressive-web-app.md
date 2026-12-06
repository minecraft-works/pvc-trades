# ADR-026: Progressive Web App

## Status
**Implemented** - 2026-11

## Context

Players use the site on a phone next to the game, often on flaky mobile
connections, and the map server and the shops Worker are community resources
that are sometimes down. The site is a static build on GitHub Pages. We want
it installable, opening instantly and offline with the last known shop data
and a clear statement of how old that data is, and updating without running a
half-old, half-new app.

## Decision

**A hand-written service worker, no Workbox.** `src/pwa/service-worker.ts`
(~2 kB brotli, its own `size-limit` entry, budget 3 kB) is bundled into
`dist/sw.js` as a classic script by `scripts/vite-plugin-pwa.ts` after each
build. The plugin lists the files to precache (the build output plus the
public files that ship; never `data.json` or source maps), hashes them into a
version (`SW_VERSION`, SHA-256 over the name and content of every precached
file, including `index.html`) and injects the list, the version and the shops
Worker URL (`dataUrl` of `public/config.json`). Nothing else varies, so
`sw.js` changes exactly when what it precaches changes; a build that changes
nothing it serves does not prompt users. (Nothing in the bundle may come from
the commit: telemetry derives its build id at runtime from the content hash in
the main chunk's file name, `src/telemetry/build-id.ts`, so a docs-only commit
produces an identical `dist/`.) The service worker has its own
`src/pwa/tsconfig.json` (WebWorker types); `npm run typecheck` runs both.

**Allow-list routing** (`src/pwa/sw-routes.ts`, pure, unit tested). Only GET
requests of three kinds are answered:

| Route | Requests | Strategy |
|-------|----------|----------|
| `navigation` | the scope or `index.html` (any query) | precached `index.html`, network on a miss |
| `shell` | precached files of this version | cache first |
| `shops` | `dataUrl` (any query), or `data.json` next to the app (localhost, preview) | see below |

Everything else gets no `respondWith`, as if there were no service worker: map
tiles (no CORS, browser HTTP cache, ADR-009/010), players and `/stream`,
telemetry, price history, other sites, every non-GET. A new Worker endpoint is
therefore passed through by construction; `sw-routes.test.ts` lists them.

**Shop data** (`src/pwa/sw-cache.ts`, pure, unit tested; cache `pvc-data-v1`,
one entry that survives versions):

- A page's first load (plain fetch, cache mode `default`) gets the stored
  copy at once if there is one, else the network. The data loader sees the
  copy and immediately refreshes, which gives stale-while-revalidate without a
  message channel (a message posted before the page listens would be lost).
  The copy may be days old, so whatever must not act on old data waits for
  that refresh: an opened cart link is matched with the current trades
  (`dataLoader.whenFresh()`, `src/data-loader/startup-tracker.ts`: settles at
  a load with fresh data, else once the first refresh has settled, fresh or
  failed). The daily-deals dashboard and its snapshot waited the same way
  until they were removed (ADR-034).
  A stored copy that can't be processed is not asked for again: the loader
  re-requests with `no-cache` (network first) at once, and Retry after a load
  error always uses `no-cache` (`fetchInitialShopData()` in
  `src/data-loader/shop-fetch.ts`).
- Refreshes (`no-cache`) go network first and fall back to the stored copy on
  a network error, a 5xx or after `SERVICE_WORKER.DATA_NETWORK_TIMEOUT_MS`;
  an answer that arrives after the timeout is still stored. Without a stored
  copy there is no timeout: a slow network beats no data.
- A 200 is stored, re-wrapped with `X-PVC-Stored-At` (epoch ms), unless the
  stored copy has the same ETag/Last-Modified. Only stored copies carry that
  header, so the app knows a response is the stored copy and how old it is
  (`src/data-loader/data-source.ts`). The freshness line then reads
  "Offline · shop data from 14:05" (with the date when older than a day).
- The service worker calls `fetch(request)` unchanged, so the HTTP cache below
  it still revalidates with `If-None-Match` and the Worker's 304s keep working.

**Lifecycle and updates.** `install` precaches into `pvc-shell-<SW_VERSION>`
(`cache: 'reload'`, so the HTTP cache can't mix in files of the previous
version) and does not skip waiting. `activate` deletes other `pvc-shell-*`
caches and claims clients, so the first visit is offline-capable without a
reload. `src/pwa/register.ts` (lazy chunk) registers `sw.js` with
`updateViaCache: 'none'` after the first data load, in production and e2e
builds only; it offers a toast "A new version is available" with **Reload**
when a new version is waiting, which posts `SKIP_WAITING`; `controllerchange`
reloads (every controlled tab, once). It checks for updates when the page
becomes visible and the last check is older than `PWA_UPDATE_CHECK_MS`. The
URL passes the page's Trusted Types CSP through a `service-worker` policy that
accepts only that URL. `online` triggers an immediate data refresh.

**Notifications.** The service worker handles `notificationclick` (for
watchlist alerts, ADR-030): it focuses a window of the app and posts
`{ type: 'open-search', url }`, or opens `notification.data.url`. The URL is
only used when it is under the scope; anything else opens the app.

## Alternatives considered

- **Workbox / vite-plugin-pwa**: ~10 kB of runtime in the worker plus a build
  plugin and dependency tree for four routes and a precache list (ADR-021);
  the hand-written worker is short enough to audit line by line.
- **Network-first navigation**: always current, but a deploy between loading
  `index.html` and its chunks breaks the page; cache-first keeps one version
  consistent and the prompt switches versions.
- **Automatic `skipWaiting`**: no prompt, but a running page would load chunks
  of another version.
- **Service-worker stale-while-revalidate with a `shops-updated` message**: the
  message can arrive before the lazily registered listener exists; the app's
  own immediate refresh is simpler and costs the same one request.

## Consequences

- A deployed version keeps running until the user accepts the prompt (or all
  tabs close); the prompt appears within an hour of returning to the tab.
- The whole build (~450 kB, Leaflet included) is downloaded once more on each
  new version. Tiles are never stored by the service worker.
- The service worker only exists in builds: `tests/pwa.spec.ts` runs against
  `vite preview` (`npm run test:e2e:pwa`, `playwright.pwa.config.ts`) and mocks
  with `context.route`, the only routes the worker's own requests pass. The
  main E2E suite sets `serviceWorkers: 'block'`.
- **Kill switch**: if a broken worker ships, deploy an `sw.js` that calls
  `self.skipWaiting()` on install and, on activate, deletes all `pvc-*` caches
  and calls `self.registration.unregister()`; the next update check (or
  navigation) installs it.
