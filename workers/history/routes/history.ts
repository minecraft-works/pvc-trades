/**
 * `GET /history?item=<name>&currency=<name>&days=<7|30|90|365>[&at=<snapshot>]`
 * → `{ item, currency, from, to, points: [[ts, median|null, min|null, offers, shops], …] }`.
 * `at` names the snapshot the client expects (the `to` of `/trends`), giving each snapshot
 * its own URL in the edge cache; any other value than the latest snapshot is redirected
 * (302, uncached) to the latest's URL.
 * `GET /history?item=<name>` → `{ item, from, to, series: [{ currency, points }] }` for the
 * currencies with the most offers (ADR-029).
 *
 * @module workers/history/routes/history
 */

import { error } from '../../shared/http.js';
import type { D1Database } from '../d1.js';
import type { Env } from '../env.js';
import { buildResponse, numberOrUndefined, type Window } from '../snapshot-answer.js';

/** Longest item or currency name; must match HISTORY_SNAPSHOT.MAX_NAME_LENGTH in src/constants/history-snapshot.ts */
const MAX_NAME_LENGTH = 128;

/** Allowed window lengths in days: any requested length snaps to one, so cache keys stay few */
const DAY_BUCKETS = [7, 30, 90, 365] as const;
const DEFAULT_DAYS = 30;

/** Currencies returned when the request names none */
const MAX_SERIES = 3;

/** `[ts, median, min, offers, shops]`; undefined serialises as JSON null (a vanished pair) */
type Point = readonly [number, number | undefined, number | undefined, number, number];

interface Query {
    readonly item: string;
    readonly currency: string | undefined;
    readonly days: number;
    /** The snapshot the client expects (`at`), so each snapshot has its own URL and edge cache entry */
    readonly at: number | undefined;
}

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

function toPoint(row: Readonly<Record<string, unknown>>): Point | undefined {
    const ts = numberOrUndefined(row['ts']);
    const offers = numberOrUndefined(row['offers']);
    const shops = numberOrUndefined(row['shops']);
    if (ts === undefined || offers === undefined || shops === undefined) { return undefined; }
    return [ts, numberOrUndefined(row['median']), numberOrUndefined(row['min']), offers, shops];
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
 * Answer `GET /history`, without CORS headers
 * @param request - Request
 * @param env - Bindings
 * @returns The history, 400 for a bad query, or a redirect to the latest snapshot's URL
 */
export async function respondHistory(request: Request, env: Env): Promise<Response> {
    const query = parseQuery(new URL(request.url));
    if (typeof query === 'string') { return error(400, query); }
    return buildResponse(request, env.DB, { days: query.days, at: query.at, load: window => loadHistory(env.DB, query, window) });
}
