/**
 * Answers that change with each hourly snapshot (`/history`, `/trends`,
 * `/new-trades`): the window of the latest snapshots of the current model, and
 * an entity tag per snapshot, so a client with the current copy gets a 304
 * without anything but the window being read.
 *
 * @module workers/history/snapshot-answer
 */

import { matchesEtag } from '../shared/http.js';
import type { D1Database } from './d1.js';

/** Version of the valuation model; must match HISTORY_MODEL_VERSION in src/constants/history-snapshot.ts */
const MODEL_VERSION = 1;

/** The cache lifetime of an answer, unless it names its own */
const CACHE_CONTROL = 'public, max-age=900, stale-while-revalidate=3600';

/** Seconds in a day */
export const SECONDS_PER_DAY = 86_400;

/** The snapshots an answer covers */
export interface Window {
    /** Latest snapshot of the current model (unix seconds), 0 without one */
    readonly to: number;
    /** Start of the requested window */
    readonly from: number;
    /** First snapshot of the current model: older points belong to another model */
    readonly start: number;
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

/**
 * A value that is a finite number
 * @param value - Value of a column
 * @returns The number, or undefined
 */
export function numberOrUndefined(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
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
 * Answer from D1, with a validator that changes with every snapshot
 * @param request - Request, for its If-None-Match
 * @param database - Database
 * @param answer - Window length, cache lifetime and reader of the body
 * @returns Response without CORS headers, as stored in the edge cache
 */
export async function buildResponse(request: Request, database: D1Database, answer: Answer): Promise<Response> {
    const window = await loadWindow(database, answer.days);
    // Another snapshot than the latest: sent on to the latest's URL, uncached and without reading the points,
    // so made-up `at` values cost no more than a 304 and never fill the edge cache
    if (answer.at !== undefined && answer.at !== window.to) {
        const latest = new URL(request.url);
        latest.searchParams.set('at', String(window.to));
        return new Response(undefined, { status: 302, headers: { 'Location': latest.href, 'Cache-Control': 'no-store' } });
    }
    const shape = answer.shape === undefined ? '' : `-s${String(answer.shape)}`;
    const etag = `"${String(window.to)}-${String(MODEL_VERSION)}${shape}"`;
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': answer.cacheControl ?? CACHE_CONTROL, 'ETag': etag };
    // Nothing to read when the client copy is current
    if (matchesEtag(request, etag)) { return new Response(undefined, { status: 304, headers }); }
    return Response.json(await answer.load(window), { status: 200, headers });
}
