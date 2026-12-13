/**
 * Price history fixtures for the history Worker's unit tests: a database with
 * the migrations applied, snapshots, pairs with points, and a timing of a
 * request with a long and a short history before its window.
 * @module tests/helpers/history-fixtures
 */

import { createD1Stub, type D1Stub } from './d1-stub.js';

export const DAY = 86_400;
/** A snapshot hour, unix seconds */
export const NOW = 1_800_000_000 - (1_800_000_000 % 3600);
/** The hourly Cron's run in the retention hour (03:40 UTC) of the day of NOW */
export const RETENTION_RUN = NOW - (NOW % DAY) + 3 * 3600 + 40 * 60;
export const SITE = 'https://minecraft-works.github.io';
export const REPOSITORY = 'minecraft-works/pvc-trades';

/** The history Worker's bindings over a stub database */
export interface HistoryBindings { DB: D1Stub; ALLOWED_ORIGINS: string; GITHUB_REPOSITORY: string; GITHUB_DISPATCH_TOKEN?: string }

/**
 * A history database with its migrations, and the Worker's bindings over it
 * @returns Both
 */
export function setup(): { database: D1Stub; env: HistoryBindings } {
    const database = createD1Stub(new URL('../../workers/history/migrations/', import.meta.url));
    return { database, env: { ALLOWED_ORIGINS: `${SITE},http://localhost:5173`, DB: database, GITHUB_REPOSITORY: REPOSITORY } };
}

/**
 * A `GET /history` request from the site
 * @param query - Query string without `?`
 * @param init - Request options
 * @returns Request
 */
export function historyRequest(query: string, init: RequestInit = {}): Request {
    return new Request(`https://pvc-history.test/history?${query}`, { headers: { Origin: SITE }, ...init });
}

/**
 * Snapshots of a model at the given times
 * @param database - Database
 * @param model - Valuation model version
 * @param times - Snapshot times, unix seconds
 */
export function snapshots(database: D1Stub, model: number, ...times: readonly number[]): void {
    for (const ts of times) {
        database.exec(`INSERT INTO snapshot(ts, model, trades, pairs, changed) VALUES (${String(ts)}, ${String(model)}, 100, 10, 1)`);
    }
}

/**
 * A pair with points `[ts, median, offers]` (min = median, shops = 2)
 * @param database - Database
 * @param id - Pair id
 * @param item - Item name
 * @param currency - Currency name
 * @param points - Its points; a null median is a vanished pair
 */
export function pair(database: D1Stub, id: number, item: string, currency: string, points: readonly (readonly [number, number | null, number])[]): void {
    database.exec(`INSERT INTO pair(id, item, currency) VALUES (${String(id)}, '${item}', '${currency}')`);
    for (const [ts, median, offers] of points) {
        const value = median === null ? 'NULL' : String(median);
        database.exec(`INSERT INTO price_point VALUES (${String(id)}, ${String(ts)}, ${value}, ${value}, ${String(offers)}, 2)`);
    }
}

/**
 * Pairs `item 1` … `item n` in diamond, each with a point every hour until `until`
 * @param database - Database
 * @param options - Number of pairs, points per pair, and the time of the latest point
 * @param options.pairs - Number of pairs
 * @param options.points - Points per pair
 * @param options.until - Time of the latest point
 * @returns The time of the oldest point
 */
export function hourlyHistory(database: D1Stub, options: { pairs: number; points: number; until: number }): number {
    const { pairs, points, until } = options;
    database.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${String(pairs)})
        INSERT INTO pair(id, item, currency) SELECT i, 'item ' || i, 'diamond' FROM n`);
    database.exec(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${String(points - 1)})
        INSERT INTO price_point SELECT p.id, ${String(until)} - i * 3600, 10 + i % 7, 10 + i % 7, 3, 3 FROM pair p CROSS JOIN n`);
    return until - (points - 1) * 3600;
}

/**
 * Time a request with the model starting at the oldest point (a long history
 * before the window) and at the window, alternately (so the Worker's in-memory
 * trends never answer), keeping the fastest of five runs of each. Only the
 * window should be read: a query that walks from the model start takes
 * time in proportion to the history before the window.
 * @param database - Database
 * @param early - Time of the oldest point
 * @param send - Sends the request
 * @returns Fastest times in ms, and the bodies with the long and the short history
 */
export async function compareModelStarts(database: D1Stub, early: number, send: () => Promise<Response>): Promise<{ long: number; short: number; bodies: unknown[] }> {
    const fastest = { long: Number.POSITIVE_INFINITY, short: Number.POSITIVE_INFINITY };
    const bodies: unknown[] = [];
    for (let round = 0; round < 5; round++) {
        for (const start of ['long', 'short'] as const) {
            database.exec(start === 'long'
                ? `INSERT INTO snapshot(ts, model, trades, pairs, changed) VALUES (${String(early)}, 1, 100, 10, 1)`
                : `DELETE FROM snapshot WHERE ts = ${String(early)}`);
            const started = performance.now();
            const response = await send();
            fastest[start] = Math.min(fastest[start], performance.now() - started);
            if (round === 0) { bodies.push(await response.json()); }
        }
    }
    return { ...fastest, bodies };
}
