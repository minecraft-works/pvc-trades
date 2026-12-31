/**
 * history — Cloudflare Worker
 *
 * Read-only API over the price history and the new trades in D1 (ADR-029,
 * ADR-034). The hourly snapshot job (scripts/history-snapshot.ts, run by
 * GitHub Actions) writes the data; this Worker only reads it, plus an hourly
 * Cron (:40): a daily retention run that deletes old points, the pairs that vanished before the
 * cutoff and trades gone for a month with plain SQL (retention.ts), and the snapshot trigger that starts the
 * workflow when GitHub's schedule left the hour without a snapshot (keep-alive.ts).
 *
 * `GET /history` → a pair's price history (routes/history.ts).
 * `GET /trends` → `{ from, to, trends: { "<item>|<currency>": <change in percent> }, windows: { "24h": {…}, "7d": {…} } }`:
 * the change since the previous snapshot of every pair that moved, and over the last 24 hours and 7 days (trends.ts).
 * `GET /new-trades` → `{ since, to, keys: [<trade key>, …] }`: the trades in stock that
 * appeared in the 24 hours up to the latest snapshot (new-trades.ts, ADR-034).
 * `GET /shop-deals` → every shop's tradable offers with their Deal %, for the game mod
 * (shop-deals.ts, ADR-046, docs/shop-deals.md).
 * `GET /map-art` → the map art pictures players sent from the game, by shop and item;
 * `GET /map-art/<hash>` → one picture; `GET /map-art/signatures` → the pictures' colour
 * signatures for the page's Similar order (routes/map-art.ts, ADR-049, ADR-055, docs/map-art.md).
 * `GET /collectables` → the server's own items players' game mods saw, with where they hang
 * (routes/collectables.ts, ADR-057 section 6).
 *
 * Caching: answers carry `Cache-Control` and an `ETag` per snapshot, with
 * `Vary: Origin` (CORS is echoed per origin). Browsers cache and revalidate
 * them, and Workers Caching (`[cache]` in wrangler.toml) serves repeats from
 * the edge without running the Worker. The Cache API (`caches.default`) is not
 * used: it does nothing on a `*.workers.dev` hostname.
 *
 * Deploy: `cd workers/history && npx wrangler d1 migrations apply pvc-history --remote && npx wrangler deploy`
 */

import { allowedOrigin, conditional, corsHeaders, error } from '../shared/http.js';
import { ANY_PATH, createRouter } from '../shared/router.js';
import type { Env } from './env.js';
import { type KeepAliveOutcome, keepSnapshotsRunning } from './keep-alive.js';
import { respondMarketPrices } from './market-prices.js';
import { loadNewTrades, NEW_TRADES_CACHE_CONTROL } from './new-trades.js';
import { runRetention } from './retention.js';
import { COLLECTABLES_ROUTES } from './routes/collectables.js';
import { respondHistory } from './routes/history.js';
import { MAP_ART_ROUTES } from './routes/map-art.js';
import { withoutQuery } from './routes/no-query.js';
import { respondRateHistory } from './routes/rate-history.js';
import { respondShopDeals } from './shop-deals.js';
import { buildResponse } from './snapshot-answer.js';
import { loadTrends, TRENDS_CACHE_CONTROL, TRENDS_SHAPE } from './trends.js';

/** The Cron runs hourly (for the snapshot trigger); retention runs in this hour (UTC) only */
const RETENTION_HOUR_UTC = 3;

/** Log lines of the snapshot trigger's outcomes worth one; the hourly 'current' is not */
const SNAPSHOT_TRIGGER_LOG: Partial<Record<KeepAliveOutcome, string>> = {
    'dispatched': 'No snapshot this hour: started the snapshot workflow',
    'enabled': 'No snapshot this hour and the snapshot workflow was turned off for inactivity: turned it on and started it',
    'has-run': 'No snapshot this hour, but the snapshot workflow is running or ran this hour: left alone',
    'left-alone': 'No snapshot this hour, but the snapshot workflow is turned off: left alone',
};

const ALLOWED_METHODS = 'GET, OPTIONS';

/** Answers without CORS headers, as stored in the edge cache; `fetch` adds them */
const route = createRouter<Env>([
    { method: 'GET', path: '/history', handle: respondHistory },
    { method: 'GET', path: '/rate-history', handle: respondRateHistory },
    // Reads only the latest snapshots, not a window of days
    {
        method: 'GET',
        path: '/trends',
        handle: withoutQuery('trends', (request, env) => buildResponse(request, env.DB,
            { days: 0, cacheControl: TRENDS_CACHE_CONTROL, shape: TRENDS_SHAPE, load: window => loadTrends(env.DB, window) })),
    },
    {
        method: 'GET',
        path: '/new-trades',
        handle: withoutQuery('new-trades', (request, env) => buildResponse(request, env.DB,
            { days: 0, cacheControl: NEW_TRADES_CACHE_CONTROL, load: window => loadNewTrades(env.DB, window) })),
    },
    { method: 'GET', path: '/shop-deals', handle: withoutQuery('shop-deals', (_request, env) => respondShopDeals(env.DB)) },
    { method: 'GET', path: '/market-prices', handle: withoutQuery('market-prices', (_request, env) => respondMarketPrices(env.DB)) },
    ...MAP_ART_ROUTES,
    ...COLLECTABLES_ROUTES,
    { method: 'GET', path: ANY_PATH, handle: () => error(404, 'Not found') },
    { method: 'OPTIONS', path: ANY_PATH, handle: () => new Response(undefined, { status: 204, headers: { 'Access-Control-Allow-Methods': ALLOWED_METHODS, 'Access-Control-Max-Age': '86400' } }) },
], {
    notFound: () => error(404, 'Not found'),
    methodNotAllowed: () => new Response(undefined, { status: 405, headers: { Allow: ALLOWED_METHODS } }),
});

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        // Date: the trends client estimates the server's clock from it (src/history/trends-client.ts)
        const cors = corsHeaders(allowedOrigin(request, env.ALLOWED_ORIGINS), { 'Access-Control-Expose-Headers': 'Date' });
        try {
            return conditional(request, await route(request, env), cors);
        } catch (error_) {
            console.error('History query failed:', error_);
            return error(503, 'History unavailable', cors);
        }
    },

    async scheduled(controller: { scheduledTime: number }, env: Env): Promise<void> {
        const now = Math.floor(controller.scheduledTime / 1000);
        try {
            const message = SNAPSHOT_TRIGGER_LOG[await keepSnapshotsRunning(env, now)];
            if (message) { console.log(message); }
        } catch (error_) {
            console.error('Snapshot workflow trigger failed:', error_);
        }
        if (new Date(controller.scheduledTime).getUTCHours() === RETENTION_HOUR_UTC) {
            await runRetention(env.DB, now);
        }
    },
};
