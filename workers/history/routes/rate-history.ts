/**
 * `GET /rate-history?from=<name>&to=<name>&days=<7|30|90|365>`
 * → `{ from, to, start, end, points: [[ts, buy|null, sell|null], …] }`.
 *
 * Serves the hourly step series of any currency pair from the unified
 * stock-weighted & 30-day smoothed `CurrencyGraph` (ADR-069), whether the
 * pair is traded directly or composed through other currencies.
 *
 * @module workers/history/routes/rate-history
 */

import { error } from '../../shared/http.js';
import type { D1Database } from '../d1.js';
import type { Env } from '../env.js';
import { buildResponse, numberOrUndefined, type Window } from '../snapshot-answer.js';

/** Longest currency name; must match HISTORY_SNAPSHOT.MAX_NAME_LENGTH */
const MAX_NAME_LENGTH = 128;

/** Allowed window lengths in days */
const DAY_BUCKETS = [7, 30, 90, 365] as const;
const DEFAULT_DAYS = 30;

/** `[ts, buy|null, sell|null]` */
type RatePoint = readonly [number, number | undefined, number | undefined];

interface RateQuery {
    readonly from: string;
    readonly to: string;
    readonly days: number;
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

type ParsedQuery = { readonly ok: true; readonly query: RateQuery } | { readonly ok: false; readonly message: string };

function parseQuery(url: URL): ParsedQuery {
    const from = parseName(url.searchParams.get('from'));
    if (!from) { return { ok: false, message: `from is required, at most ${String(MAX_NAME_LENGTH)} characters` }; }
    const to = parseName(url.searchParams.get('to'));
    if (!to) { return { ok: false, message: `to is required, at most ${String(MAX_NAME_LENGTH)} characters` }; }
    const days = parseDays(url.searchParams.get('days'));
    if (days === undefined) { return { ok: false, message: 'days must be a positive whole number' }; }
    return { ok: true, query: { from, to, days } };
}

function toPoint(row: Readonly<Record<string, unknown>>): RatePoint | undefined {
    const ts = numberOrUndefined(row['ts']);
    if (ts === undefined) { return undefined; }
    return [ts, numberOrUndefined(row['buy']), numberOrUndefined(row['sell'])];
}

async function loadPoints(database: D1Database, from: string, to: string, window: Window): Promise<RatePoint[]> {
    const { results } = await database.prepare(`SELECT ts, buy, sell FROM rate_point
        WHERE from_currency = ?1 AND to_currency = ?2 AND ts <= ?5
          AND ts >= coalesce((SELECT max(ts) FROM rate_point WHERE from_currency = ?1 AND to_currency = ?2 AND ts <= ?3), ?3)
          AND ts >= ?4
        ORDER BY ts`).bind(from, to, window.from, window.start, window.to).all();
    return results.map(row => toPoint(row)).filter(point => point !== undefined);
}

/**
 * Handle `GET /rate-history`, without CORS headers (added by `workers/history/index.ts`).
 * @param request - Incoming request
 * @param env - Worker bindings
 * @returns JSON response with ETag and Cache-Control, or 400 on invalid query
 */
export async function respondRateHistory(request: Request, env: Env): Promise<Response> {
    const parsed = parseQuery(new URL(request.url));
    if (!parsed.ok) { return error(400, parsed.message); }
    const { query } = parsed;
    return buildResponse(request, env.DB, {
        days: query.days,
        load: async (window) => ({
            from: query.from,
            to: query.to,
            start: window.from,
            end: window.to,
            points: window.to > 0 ? await loadPoints(env.DB, query.from, query.to, window) : [],
        }),
    });
}
