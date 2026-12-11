/**
 * Keeping each picture's and piece's newest places (ADR-049 section 10): the
 * sync Worker trims the keys a report touched. Next to the history database's
 * other code, which the sync Worker writes too.
 *
 * @module workers/history/map-place-trim
 */

import type { D1Database, D1PreparedStatement } from './d1.js';

/**
 * Keep the newest published places of some keys: a window over the primary key's index, so it reads only their rows. The
 * per-row count it replaced read every place for every place, and used up
 * D1's free daily row reads in an evening of map art (2026-12)
 * @param database - Database
 * @param max - Places kept per key
 * @param keys - The pictures' hashes and pieces' keys just reported
 * @returns Statement
 */
export function trimPlaces(database: D1Database, max: number, keys: readonly string[]): D1PreparedStatement {
    return database.prepare(`DELETE FROM map_place WHERE rowid IN (SELECT rowid FROM (
        SELECT rowid, row_number() OVER (PARTITION BY key ORDER BY reported_at DESC, rowid DESC) AS newest
        FROM map_place WHERE pending = 0 AND key IN (SELECT value FROM json_each(?2))) WHERE newest > ?1)`).bind(max, JSON.stringify(keys));
}