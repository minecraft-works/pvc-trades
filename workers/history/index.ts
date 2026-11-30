/**
 * history — Cloudflare Worker
 *
 * Read-only API over the price history in D1 (ADR-029). The hourly snapshot
 * job (scripts/history-snapshot.ts, run by GitHub Actions) writes the data;
 * this Worker only reads it, plus a daily retention Cron that deletes old
 * points with plain SQL.
 *
 * `GET /history?item=<name>&currency=<name>&days=<7|30|90|365>`
 * → `{ item, currency, from, to, points: [[ts, median|null, min|null, offers, shops], …] }`
 * `GET /history?item=<name>` → `{ item, from, to, series: [{ currency, points }] }` for the
 * currencies with the most offers.
 *
 * Deploy: `cd workers/history && npx wrangler d1 migrations apply pvc-history --remote && npx wrangler deploy`
 */

/** The part of a D1 prepared statement used here */
export interface D1PreparedStatement {
    bind: (...values: readonly (string | number)[]) => D1PreparedStatement;
    all: () => Promise<{ results: readonly Record<string, unknown>[] }>;
    run: () => Promise<unknown>;
}

/** The part of a D1 database binding used here */
export interface D1Database {
    prepare: (query: string) => D1PreparedStatement;
    batch: (statements: readonly D1PreparedStatement[]) => Promise<unknown>;
}

export interface Env {
    DB: D1Database;
    /** Comma-separated origins allowed to read the API from a browser */
    ALLOWED_ORIGINS: string;
}

/** The part of the Workers `ExecutionContext` used here */
interface ExecutionContext {
    waitUntil: (promise: Promise<unknown>) => void;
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

/** Points older than this are deleted, except each pair's latest (it still holds) */
const RETENTION_DAYS = 730;

/** The retention Cron cleans one of this many slices of the pairs per day, to bound D1 reads */
const RETENTION_SLICES = 7;

const SECONDS_PER_DAY = 86_400;
const ALLOWED_METHODS = 'GET, OPTIONS';
const CACHE_CONTROL = 'public, max-age=900, stale-while-revalidate=3600';

/** `[ts, median, min, offers, shops]`; undefined serialises as JSON null (a vanished pair) */
type Point = readonly [number, number | undefined, number | undefined, number, number];

interface Query {
    readonly item: string;
    readonly currency: string | undefined;
    readonly days: number;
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
    return { item, currency, days };
}

/**
 * The URL a query is cached under: same query, same key, whatever else the request had
 * @param url - Request URL
 * @param query - Validated query
 * @returns Normalised URL
 */
function cacheKey(url: URL, query: Query): string {
    const parameters = new URLSearchParams({ item: query.item });
    if (query.currency !== undefined) { parameters.set('currency', query.currency); }
    parameters.set('days', String(query.days));
    return `${url.origin}/history?${parameters.toString()}`;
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
        ? { Vary: 'Origin', 'Access-Control-Allow-Origin': origin }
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

/** The part of the Workers edge cache (`caches.default`) used here */
interface EdgeCache {
    match: (key: string) => Promise<Response | undefined>;
    put: (key: string, response: Response) => Promise<void>;
}

function isEdgeCache(value: unknown): value is EdgeCache {
    return typeof value === 'object' && value !== null
        && 'match' in value && typeof value.match === 'function'
        && 'put' in value && typeof value.put === 'function';
}

/**
 * The edge cache
 * @returns `caches.default`, or undefined outside Cloudflare
 */
function edgeCache(): EdgeCache | undefined {
    const storage: unknown = globalThis.caches;
    if (typeof storage !== 'object' || storage === null || !('default' in storage)) { return undefined; }
    return isEdgeCache(storage.default) ? storage.default : undefined;
}

// ============================================================================
// Queries
// ============================================================================

function numberOrUndefined(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function toPoint(row: Readonly<Record<string, unknown>>): Point | undefined {
    const ts = numberOrUndefined(row.ts);
    const offers = numberOrUndefined(row.offers);
    const shops = numberOrUndefined(row.shops);
    if (ts === undefined || offers === undefined || shops === undefined) { return undefined; }
    return [ts, numberOrUndefined(row.median), numberOrUndefined(row.min), offers, shops];
}

async function loadWindow(database: D1Database, days: number): Promise<Window> {
    const { results } = await database.prepare('SELECT max(ts) AS latest, min(ts) AS start FROM snapshot WHERE model = ?1')
        .bind(MODEL_VERSION).all();
    const to = numberOrUndefined(results[0]?.latest) ?? 0;
    const start = numberOrUndefined(results[0]?.start) ?? 0;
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
    const { results } = await database.prepare(`SELECT ts, median, min, offers, shops FROM price_point
        WHERE pair_id = ?1 AND ts >= ?3 AND ts <= ?4
          AND ts >= coalesce((SELECT max(ts) FROM price_point WHERE pair_id = ?1 AND ts <= ?2), ?2)
        ORDER BY ts`).bind(pairId, window.from, window.start, window.to).all();
    return results.map(row => toPoint(row)).filter(point => point !== undefined);
}

async function findPair(database: D1Database, item: string, currency: string): Promise<number | undefined> {
    const { results } = await database.prepare('SELECT id FROM pair WHERE item = ?1 AND currency = ?2').bind(item, currency).all();
    return numberOrUndefined(results[0]?.id);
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
        const id = numberOrUndefined(row.id);
        return id !== undefined && typeof row.currency === 'string' ? [{ id, currency: row.currency }] : [];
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
 * Answer a valid query from D1, with a validator that changes with every snapshot
 * @param request - Request, for its If-None-Match
 * @param env - Bindings
 * @param query - Validated query
 * @returns Response without CORS headers, as stored in the edge cache
 */
async function buildResponse(request: Request, env: Env, query: Query): Promise<Response> {
    const window = await loadWindow(env.DB, query.days);
    const etag = `"${String(window.to)}-${String(MODEL_VERSION)}"`;
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': CACHE_CONTROL, ETag: etag };
    // Nothing to read when the client copy is current
    if (matchesEtag(request, etag)) { return new Response(undefined, { status: 304, headers }); }
    return Response.json(await loadHistory(env.DB, query, window), { status: 200, headers });
}

// ============================================================================
// Retention
// ============================================================================

/**
 * Delete points older than the retention period in one slice of the pairs,
 * keeping each pair's latest point (it still holds), and old snapshots except
 * each model's first (it marks where the model's history starts)
 * @param database - Database
 * @param now - Current time in unix seconds
 */
async function applyRetention(database: D1Database, now: number): Promise<void> {
    const cutoff = now - RETENTION_DAYS * SECONDS_PER_DAY;
    const { results } = await database.prepare('SELECT min(ts) AS oldest, (SELECT max(id) FROM pair) AS pairs FROM snapshot').all();
    const oldest = numberOrUndefined(results[0]?.oldest);
    const pairs = numberOrUndefined(results[0]?.pairs) ?? 0;
    if (oldest === undefined || oldest >= cutoff) { return; }

    const sliceSize = Math.ceil(pairs / RETENTION_SLICES) || 1;
    const slice = Math.floor(now / SECONDS_PER_DAY) % RETENTION_SLICES;
    const firstPair = slice * sliceSize;
    await database.batch([
        database.prepare(`DELETE FROM price_point WHERE pair_id >= ?2 AND pair_id < ?3 AND ts < ?1
            AND ts < (SELECT max(latest.ts) FROM price_point latest WHERE latest.pair_id = price_point.pair_id)`)
            .bind(cutoff, firstPair, firstPair + sliceSize),
        database.prepare('DELETE FROM snapshot WHERE ts < ?1 AND ts NOT IN (SELECT min(ts) FROM snapshot GROUP BY model)').bind(cutoff),
    ]);
}

export default {
    async fetch(request: Request, env: Env, context?: ExecutionContext): Promise<Response> {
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
        const url = new URL(request.url);
        if (url.pathname !== '/history') { return errorResponse(404, 'Not found', cors); }
        const query = parseQuery(url);
        if (typeof query === 'string') { return errorResponse(400, query, cors); }

        const cache = edgeCache();
        const key = cacheKey(url, query);
        const cached = await cache?.match(key);
        if (cached) { return withCors(request, cached, cors); }
        try {
            const response = await buildResponse(request, env, query);
            if (cache && response.status === 200) { context?.waitUntil(cache.put(key, response.clone())); }
            return withCors(request, response, cors);
        } catch (error) {
            console.error('History query failed:', error);
            return errorResponse(503, 'History unavailable', cors);
        }
    },

    async scheduled(controller: { scheduledTime: number }, env: Env): Promise<void> {
        await applyRetention(env.DB, Math.floor(controller.scheduledTime / 1000));
    },
};
