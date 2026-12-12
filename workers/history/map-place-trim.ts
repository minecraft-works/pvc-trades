/**
 * Keeping each picture's and piece's newest places (ADR-049 section 10): the
 * sync Worker trims the keys a report touched. Next to the history database's
 * other code, which the sync Worker writes too.
 *
 * @module workers/history/map-place-trim
 */

import type { D1Database, D1PreparedStatement } from './d1.js';

/**
 * Keep the newest published places of some keys: one statement per key, each
 * reading only that key's rows through the primary key's index. A per-row
 * count over the whole table used up D1's free daily row reads in an evening
 * of map art (2026-12), and a window over all keys still scanned the table
 * (`+pending` keeps the planner on the key's index, not the one on pending)
 * @param database - Database
 * @param max - Places kept per key
 * @param keys - The pictures' hashes and pieces' keys just reported
 * @returns Statements, one per key
 */
export function trimPlaces(database: D1Database, max: number, keys: readonly string[]): D1PreparedStatement[] {
    return [...new Set(keys)].map(key => database.prepare(`DELETE FROM map_place WHERE key = ?1 AND +pending = 0 AND rowid NOT IN (
        SELECT rowid FROM map_place WHERE key = ?1 AND +pending = 0 ORDER BY reported_at DESC, rowid DESC LIMIT ?2)`).bind(key, max));
}