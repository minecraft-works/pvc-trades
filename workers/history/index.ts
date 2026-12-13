/**
 * history — Cloudflare Worker
 *
 * Read-only API over the price history and the new trades in D1 (ADR-029,
 * ADR-034). The hourly snapshot job (scripts/history-snapshot.ts, run by
 * GitHub Actions) writes the data; this Worker only reads it, plus an hourly
 * Cron (:40): a daily retention run that deletes old points, the pairs that vanished before the
 * cutoff and trades gone for a month with plain SQL, and the snapshot trigger that starts the
 * workflow when GitHub's schedule left the hour without a snapshot (keep-alive.ts).
 *
 * `GET /history?item=<name>&currency=<name>&days=<7|30|90|365>[&at=<snapshot>]`
 * → `{ item, currency, from, to, points: [[ts, median|null, min|null, offers, shops], …] }`.
 * `at` names the snapshot the client expects (the `to` of `/trends`), giving each snapshot
 * its own URL in the edge cache; any other value than the latest snapshot is redirected
 * (302, uncached) to the latest's URL.
 * `GET /history?item=<name>` → `{ item, from, to, series: [{ currency, points }] }` for the
 * currencies with the most offers.
 * `GET /trends` → `{ from, to, trends: { "<item>|<currency>": <change in percent> }, windows: { "24h": {…}, "7d": {…} } }`:
 * the change since the previous snapshot of every pair that moved, and over the last 24 hours and 7 days (trends.ts).
 * `GET /new-trades` → `{ since, to, keys: [<trade key>, …] }`: the trades in stock that
 * appeared in the 24 hours up to the latest snapshot (new-trades.ts, ADR-034).
 * `GET /shop-deals` → every shop's tradable offers with their Deal %, for the game mod
 * (shop-deals.ts, ADR-046, docs/shop-deals.md).
 * `GET /map-art` → the map art pictures players sent from the game, by shop and item;
 * `GET /map-art/<hash>` → one picture; `GET /map-art/signatures` → the pictures' colour
 * signatures for the page's Similar order (map-art.ts, ADR-049, docs/map-art.md).
 *
 * Caching: answers carry `Cache-Control` and an `ETag` per snapshot, with
 * `Vary: Origin` (CORS is echoed per origin). Browsers cache and revalidate
 * them, and Workers Caching (`[cache]` in wrangler.toml) serves repeats from
 * the edge without running the Worker. The Cache API (`caches.default`) is not
 * used: it does nothing on a `*.workers.dev` hostname.
 *
 * Deploy: `cd workers/history && npx wrangler d1 migrations apply pvc-history --remote && npx wrangler deploy`
 */

import type { D1Database } from './d1.js';
import { type KeepAliveOutcome, keepSnapshotsRunning } from './keep-alive.js';
import { deleteOldMapArt, routeMapArt } from './map-art.js';
import { deleteGoneTrades, loadNewTrades, NEW_TRADES_CACHE_CONTROL } from './new-trades.js';
import { respondShopDeals } from './shop-deals.js';
import { loadTrends, TRENDS_CACHE_CONTROL, TRENDS_SHAPE } from './trends.js';

export interface Env {
    DB: D1Database;
    /** Comma-separated origins allowed to read the API from a browser */
    ALLOWED_ORIGINS: string;
    /** `owner/name` of the repository with the snapshot workflow (keep-alive.ts) */
    GITHUB_REPOSITORY?: string;
    /** Secret: fine-grained token with "Actions: read and write" on that repository; unset turns the snapshot trigger off */
    GITHUB_DISPATCH_TOKEN?: string;
}

/** Version of the valuation model; must match HISTORY_MODEL_VERSION in src/constants.ts */
const MODEL_VERSION = 1;

/** Longest item or currency name; must match HISTORY_SNAPSHOT.MAX_NAME_LENGTH in src/constants.ts */
const MAX_NAME_LENGTH = 128;

/** Allowed window lengths in days: any requested length snaps to one, so cache keys stay few */
const DAY_BUCKETS = [7, 30, 90, 365] as const;
const DEFAULT_DAYS = 30;

/** Currencies returned when the request names none */
const MAX_SERIES = 3;

/** Points older than this are deleted, except the one that holds at the cutoff (and so each pair's latest) */
const RETENTION_DAYS = 730;

/** The retention Cron cleans one of this many slices of the pairs per day, to bound D1 reads */
const RETENTION_SLICES = 7;

/** Most pairs one retention run removes (and clears of points first), so its writes stay bounded */
const MAX_PAIR_DELETES_PER_RUN = 1000;

/**
 * The points of the pairs in a slice that vanished before the cutoff and never came back: their
 * latest point is a vanished marker (no median) older than the cutoff, which is all retention left
 * of them. Walks the slice's pairs (CROSS JOIN fixes the order, as in ADR-029 §3) with primary-key
 * lookups. ?1 cutoff, ?2 and ?3 the slice's pair ids (exclusive, inclusive), ?4 most pairs.
 */
const DELETE_VANISHED_POINTS = `DELETE FROM price_point WHERE pair_id IN (
    SELECT p.id FROM pair p CROSS JOIN price_point latest
        ON latest.pair_id = p.id AND latest.ts = (SELECT max(ts) FROM price_point WHERE pair_id = p.id)
    WHERE p.id > ?2 AND p.id <= ?3 AND latest.ts < ?1 AND latest.median IS NULL LIMIT ?4)`;

/**
 * The pairs of a slice without a point (those just cleared, and any left by a job run that
 * failed between its two statements): `/trends` and the job walk every pair, so they must not pile up.
 * ?1 and ?2 the slice's pair ids (exclusive, inclusive), ?3 most pairs.
 */
const DELETE_EMPTY_PAIRS = `DELETE FROM pair WHERE id IN (
    SELECT p.id FROM pair p WHERE p.id > ?1 AND p.id <= ?2
        AND NOT EXISTS (SELECT 1 FROM price_point WHERE pair_id = p.id) LIMIT ?3)`;

/** The Cron runs hourly (for the snapshot trigger); retention runs in this hour (UTC) only */
const RETENTION_HOUR_UTC = 3;

/** Log lines of the snapshot trigger's outcomes worth one; the hourly 'current' is not */
const SNAPSHOT_TRIGGER_LOG: Partial<Record<KeepAliveOutcome, string>> = {
    'dispatched': 'No snapshot this hour: started the snapshot workflow',
    'enabled': 'No snapshot this hour and the snapshot workflow was turned off for inactivity: turned it on and started it',
    'has-run': 'No snapshot this hour, but the snapshot workflow is running or ran this hour: left alone',
    'left-alone': 'No snapshot this hour, but the snapshot workflow is turned off: left alone',
};

const SECONDS_PER_DAY = 86_400;
const ALLOWED_METHODS = 'GET, OPTIONS';
const CACHE_CONTROL = 'public, max-age=900, stale-while-revalidate=3600';

/** `[ts, median, min, offers, shops]`; undefined serialises as JSON null (a vanished pair) */
type Point = readonly [number, number | undefined, number | undefined, number, number];

interface Query {
    readonly item: string;
    readonly currency: string | undefined;
    readonly days: number;
    /** The snapshot the client expects (`at`), so each snapshot has its own URL and edge cache entry */
    readonly at: number | undefined;
}

/** What {@link buildResponse} answers with */
interface Answer {
    /** Window length */
    readonly days: number;
    /** Defaults to {@link CACHE_CONTROL} */
    readonly cacheControl?: string;
    /** The snapshot the URL names; another one than the latest is redirected to the latest */
    readonly at?: number | undefined;
    /** Version of the body's shape, in the ETag, so a cached copy of an older shape is not revalidated as current */
    readonly shape?: number;
    /** Reads the body for the window */
    readonly load: (window: Window) => Promise<unknown>;
}

interface Window {
    /** Latest snapshot of the current model (unix seconds), 0 without one */
    readonly to: number;
    /** Start of the requested window */
    readonly from: number;
    /** First snapshot of the current model: older points belong to another model */
    readonly start: number;
}

// ============================================================================
// Request parsing and responses
// ============================================================================

function parseName(value: string | null): string | undefined {
    const name = value?.trim().toLowerCase();
    return name && name.length <= MAX_NAME_LENGTH ? name : undefined;
}

function parseDays(value: string | null): number | undefined {
    if (value === null) { return DEFAULT_DAYS; }
    if (!/^\d{1,4}$/.test(value)) { return undefined; }
    const days = Number(value);
    if (days < 1) { return undefined; }
    return DAY_BUCKETS.find(bucket => bucket >= days) ?? DAY_BUCKETS.at(-1);
}

/**
 * Validate and normalise the query
 * @param url - Request URL
 * @returns The query, or an error message
 */
function parseQuery(url: URL): Query | string {
    const item = parseName(url.searchParams.get('item'));
    if (!item) { return `item is required, at most ${String(MAX_NAME_LENGTH)} characters`; }
    const rawCurrency = url.searchParams.get('currency');
    const currency = rawCurrency === null ? undefined : parseName(rawCurrency);
    if (rawCurrency !== null && !currency) { return `currency must be at most ${String(MAX_NAME_LENGTH)} characters`; }
    const days = parseDays(url.searchParams.get('days'));
    if (days === undefined) { return 'days must be a positive whole number'; }
    const rawAt = url.searchParams.get('at');
    if (rawAt !== null && !/^\d{1,12}$/.test(rawAt)) { return 'at must be a snapshot time in unix seconds'; }
    return { item, currency, days, at: rawAt === null ? undefined : Number(rawAt) };
}

/**
 * CORS headers: the request's origin is echoed only when it is on the allowlist
 * @param request - Request
 * @param env - Bindings with the allowlist
 * @returns Headers to add to every response
 */
function corsHeaders(request: Request, env: Env): Record<string, string> {
    const origin = request.headers.get('Origin');
    const allowed = env.ALLOWED_ORIGINS.split(',').map(entry => entry.trim());
    return origin !== null && allowed.includes(origin)
        // Date: the trends client estimates the server's clock from it (src/history/trends-client.ts)
        ? { Vary: 'Origin', 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'Date' }
        : { Vary: 'Origin' };
}

function errorResponse(status: number, message: string, cors: Record<string, string>): Response {
    return Response.json({ error: message }, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });
}

function stripWeakPrefix(tag: string): string {
    return tag.trim().replace(/^W\//, '');
}

/**
 * Whether the client's copy is current. Entity tags are compared weakly:
 * Cloudflare weakens them when it compresses a response.
 * @param request - Request with If-None-Match, if any
 * @param etag - Current entity tag
 * @returns True when the request names the current tag
 */
function matchesEtag(request: Request, etag: string): boolean {
    const header = request.headers.get('If-None-Match');
    if (header === null) { return false; }
    return header.split(',').some(tag => stripWeakPrefix(tag) === stripWeakPrefix(etag));
}

/**
 * Add CORS headers to a (possibly cached) response, or answer 304 when the client copy is current
 * @param request - Request
 * @param response - Response without CORS headers
 * @param cors - CORS headers for this request
 * @returns Response to send
 */
function withCors(request: Request, response: Response, cors: Record<string, string>): Response {
    const etag = response.headers.get('ETag');
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(cors)) { headers.set(name, value); }
    if (etag !== null && matchesEtag(request, etag)) {
        return new Response(undefined, { status: 304, headers });
    }
    return new Response(response.body, { status: response.status, headers });
}

// ============================================================================
// Queries
// ============================================================================

function numberOrUndefined(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function toPoint(row: Readonly<Record<string, unknown>>): Point | undefined {
    const ts = numberOrUndefined(row['ts']);
    const offers = numberOrUndefined(row['offers']);
    const shops = numberOrUndefined(row['shops']);
    if (ts === undefined || offers === undefined || shops === undefined) { return undefined; }
    return [ts, numberOrUndefined(row['median']), numberOrUndefined(row['min']), offers, shops];
}

async function loadWindow(database: D1Database, days: number): Promise<Window> {
    // Two index lookups (snapshot_model_ts) instead of a scan of all snapshots
    const { results } = await database.prepare(`SELECT (SELECT max(ts) FROM snapshot WHERE model = ?1) AS latest,
        (SELECT min(ts) FROM snapshot WHERE model = ?1) AS start`).bind(MODEL_VERSION).all();
    const to = numberOrUndefined(results[0]?.['latest']) ?? 0;
    const start = numberOrUndefined(results[0]?.['start']) ?? 0;
    return { to, start, from: Math.max(0, to - days * SECONDS_PER_DAY) };
}

/**
 * Points of one pair in the window, starting with the last point before it
 * (the step that holds at the window's start), never older than the model
 * @param database - Database
 * @param pairId - Pair
 * @param window - Window and model start
 * @returns Points sorted by time
 */
async function loadPoints(database: D1Database, pairId: number, window: Window): Promise<Point[]> {
    // One lower bound, so SQLite seeks to it instead of walking from the model start (see trends.ts)
    const { results } = await database.prepare(`SELECT ts, median, min, offers, shops FROM price_point
        WHERE pair_id = ?1 AND ts <= ?4
          AND ts >= max(?3, coalesce((SELECT max(ts) FROM price_point WHERE pair_id = ?1 AND ts <= ?2), ?2))
        ORDER BY ts`).bind(pairId, window.from, window.start, window.to).all();
    return results.map(row => toPoint(row)).filter(point => point !== undefined);
}

async function findPair(database: D1Database, item: string, currency: string): Promise<number | undefined> {
    const { results } = await database.prepare('SELECT id FROM pair WHERE item = ?1 AND currency = ?2').bind(item, currency).all();
    return numberOrUndefined(results[0]?.['id']);
}

/**
 * The currencies an item sells for with the most offers at their latest point
 * @param database - Database
 * @param item - Item name
 * @param window - Window and model start
 * @returns Pair ids and currencies, most offers first
 */
async function findTopPairs(database: D1Database, item: string, window: Window): Promise<{ id: number; currency: string }[]> {
    const { results } = await database.prepare(`SELECT p.id AS id, p.currency AS currency FROM pair p
        JOIN price_point pt ON pt.pair_id = p.id
        WHERE p.item = ?1 AND pt.offers > 0 AND pt.ts >= ?2
          AND pt.ts = (SELECT max(ts) FROM price_point WHERE pair_id = p.id)
        ORDER BY pt.offers DESC, p.currency LIMIT ?3`).bind(item, window.start, MAX_SERIES).all();
    return results.flatMap((row) => {
        const id = numberOrUndefined(row['id']);
        return id !== undefined && typeof row['currency'] === 'string' ? [{ id, currency: row['currency'] }] : [];
    });
}

async function loadHistory(database: D1Database, query: Query, window: Window): Promise<unknown> {
    const range = { item: query.item, from: window.from, to: window.to };
    if (window.to === 0) {
        return query.currency === undefined ? { ...range, series: [] } : { ...range, currency: query.currency, points: [] };
    }
    if (query.currency !== undefined) {
        const pairId = await findPair(database, query.item, query.currency);
        const points = pairId === undefined ? [] : await loadPoints(database, pairId, window);
        return { ...range, currency: query.currency, points };
    }
    const pairs = await findTopPairs(database, query.item, window);
    const series = await Promise.all(pairs.map(async pair => ({ currency: pair.currency, points: await loadPoints(database, pair.id, window) })));
    return { ...range, series };
}

/**
 * Answer from D1, with a validator that changes with every snapshot
 * @param request - Request, for its If-None-Match
 * @param env - Bindings
 * @param answer - Window length, cache lifetime and reader of the body
 * @returns Response without CORS headers, as stored in the edge cache
 */
async function buildResponse(request: Request, env: Env, answer: Answer): Promise<Response> {
    const window = await loadWindow(env.DB, answer.days);
    // Another snapshot than the latest: sent on to the latest's URL, uncached and without reading the points,
    // so made-up `at` values cost no more than a 304 and never fill the edge cache
    if (answer.at !== undefined && answer.at !== window.to) {
        const latest = new URL(request.url);
        latest.searchParams.set('at', String(window.to));
        return new Response(undefined, { status: 302, headers: { Location: latest.href, 'Cache-Control': 'no-store' } });
    }
    const shape = answer.shape === undefined ? '' : `-s${String(answer.shape)}`;
    const etag = `"${String(window.to)}-${String(MODEL_VERSION)}${shape}"`;
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': answer.cacheControl ?? CACHE_CONTROL, ETag: etag };
    // Nothing to read when the client copy is current
    if (matchesEtag(request, etag)) { return new Response(undefined, { status: 304, headers }); }
    return Response.json(await answer.load(window), { status: 200, headers });
}

/**
 * The answer a GET request asks for
 * @param request - Request
 * @param env - Bindings
 * @returns Reader of the answer, or an error message with its status
 */
function route(request: Request, env: Env): (() => Promise<Response>) | { readonly status: number; readonly message: string } {
    const url = new URL(request.url);
    if (url.pathname === '/trends') {
        // One URL only, so every request can come from the edge cache
        if (url.search !== '') { return { status: 400, message: 'trends takes no query' }; }
        // Reads only the latest snapshots, not a window of days
        return () => buildResponse(request, env, { days: 0, cacheControl: TRENDS_CACHE_CONTROL, shape: TRENDS_SHAPE, load: window => loadTrends(env.DB, window) });
    }
    if (url.pathname === '/new-trades') {
        if (url.search !== '') { return { status: 400, message: 'new-trades takes no query' }; }
        return () => buildResponse(request, env, { days: 0, cacheControl: NEW_TRADES_CACHE_CONTROL, load: window => loadNewTrades(env.DB, window) });
    }
    if (url.pathname === '/shop-deals') {
        if (url.search !== '') { return { status: 400, message: 'shop-deals takes no query' }; }
        return () => respondShopDeals(env.DB);
    }
    const mapArt = routeMapArt(url, env.DB);
    if (mapArt !== undefined) { return mapArt; }
    if (url.pathname !== '/history') { return { status: 404, message: 'Not found' }; }
    const query = parseQuery(url);
    if (typeof query === 'string') { return { status: 400, message: query }; }
    return () => buildResponse(request, env, { days: query.days, at: query.at, load: window => loadHistory(env.DB, query, window) });
}

/**
 * Answer a GET request
 * @param request - Request
 * @param env - Bindings
 * @param cors - CORS headers for this request
 * @returns Response with CORS headers
 */
async function handleGet(request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
    const respond = route(request, env);
    if (typeof respond !== 'function') { return errorResponse(respond.status, respond.message, cors); }
    try {
        return withCors(request, await respond(), cors);
    } catch (error) {
        console.error('History query failed:', error);
        return errorResponse(503, 'History unavailable', cors);
    }
}

// ============================================================================
// Retention
// ============================================================================

/**
 * Delete points older than the retention period in one slice of the pairs,
 * keeping the point that holds at the cutoff (the step at the start of any
 * window, and the pair's latest when nothing changed since), and old snapshots except
 * each model's first (it marks where the model's history starts)
 * @param database - Database
 * @param now - Current time in unix seconds
 */
async function applyRetention(database: D1Database, now: number): Promise<void> {
    const cutoff = now - RETENTION_DAYS * SECONDS_PER_DAY;
    const { results } = await database.prepare('SELECT min(ts) AS oldest, (SELECT max(id) FROM pair) AS pairs FROM snapshot').all();
    const oldest = numberOrUndefined(results[0]?.['oldest']);
    const pairs = numberOrUndefined(results[0]?.['pairs']) ?? 0;
    if (oldest === undefined || oldest >= cutoff) { return; }

    // Pair ids start at 1: slice n covers ids (n ? size, (n + 1) ? size]
    const sliceSize = Math.ceil(pairs / RETENTION_SLICES) || 1;
    const slice = Math.floor(now / SECONDS_PER_DAY) % RETENTION_SLICES;
    const firstPair = slice * sliceSize;
    const slicePairs = [firstPair, firstPair + sliceSize];
    await database.batch([
        database.prepare(`DELETE FROM price_point WHERE pair_id > ?2 AND pair_id <= ?3 AND ts < ?1
            AND ts < (SELECT max(kept.ts) FROM price_point kept WHERE kept.pair_id = price_point.pair_id AND kept.ts <= ?1)`)
            .bind(cutoff, ...slicePairs),
        database.prepare(DELETE_VANISHED_POINTS).bind(cutoff, ...slicePairs, MAX_PAIR_DELETES_PER_RUN),
        database.prepare(DELETE_EMPTY_PAIRS).bind(...slicePairs, MAX_PAIR_DELETES_PER_RUN),
        database.prepare('DELETE FROM snapshot WHERE ts < ?1 AND ts NOT IN (SELECT min(ts) FROM snapshot GROUP BY model)').bind(cutoff),
    ]);
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const cors = corsHeaders(request, env);
        if (request.method === 'OPTIONS') {
            return new Response(undefined, {
                status: 204,
                headers: { ...cors, 'Access-Control-Allow-Methods': ALLOWED_METHODS, 'Access-Control-Max-Age': '86400' },
            });
        }
        if (request.method !== 'GET') {
            return new Response(undefined, { status: 405, headers: { ...cors, Allow: ALLOWED_METHODS } });
        }
        return handleGet(request, env, cors);
    },

    async scheduled(controller: { scheduledTime: number }, env: Env): Promise<void> {
        const now = Math.floor(controller.scheduledTime / 1000);
        try {
            const message = SNAPSHOT_TRIGGER_LOG[await keepSnapshotsRunning(env, now)];
            if (message) { console.log(message); }
        } catch (error) {
            console.error('Snapshot workflow trigger failed:', error);
        }
        if (new Date(controller.scheduledTime).getUTCHours() === RETENTION_HOUR_UTC) {
            await deleteGoneTrades(env.DB, now);
            await applyRetention(env.DB, now);
            await deleteOldMapArt(env.DB, now);
        }
    },
};
