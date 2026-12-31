/**
 * The history database's daily retention run (the 03:xx UTC Cron, ADR-029,
 * ADR-034, ADR-049): old price points in one slice of the pairs, the pairs
 * that vanished before the cutoff, trades gone for a month, and the map art
 * nobody reported for long. Plain SQL with bounded reads and writes.
 *
 * @module workers/history/retention
 */

import type { D1Database } from './d1.js';
import { deleteGoneTrades } from './new-trades.js';
import { numberOrUndefined, SECONDS_PER_DAY } from './snapshot-answer.js';

/** Points older than this are deleted, except the one that holds at the cutoff (and so each pair's latest) */
const RETENTION_DAYS = 730;

/** The retention Cron cleans one of this many slices of the pairs per day, to bound D1 reads */
const RETENTION_SLICES = 7;

/** Most pairs one retention run removes (and clears of points first), so its writes stay bounded */
const MAX_PAIR_DELETES_PER_RUN = 1000;

const DAY_MS = SECONDS_PER_DAY * 1000;

/** A published picture nobody reported for this long is dropped (the shop may have sold out or gone) */
const PUBLISHED_TTL_MS = 180 * DAY_MS;

/** A pending picture is dropped after this long (as the sync Worker does when it writes) */
const PENDING_TTL_MS = 30 * DAY_MS;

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

    // Pair ids start at 1: slice n covers ids (n × size, (n + 1) × size]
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
        database.prepare(`DELETE FROM rate_point WHERE ts < ?1
            AND ts < (SELECT max(kept.ts) FROM rate_point kept
                WHERE kept.from_currency = rate_point.from_currency AND kept.to_currency = rate_point.to_currency AND kept.ts <= ?1)`).bind(cutoff),
    ]);
}

/**
 * A condition: a picture or piece was seen in an item frame lately, however long ago it was sent
 * @param column - The column with its hash or key
 * @returns SQL, with the cutoff as `?1`
 */
function seenLately(column: string): string {
    return `EXISTS (SELECT 1 FROM map_place p WHERE p.key = ${column} AND p.pending = 0 AND p.reported_at >= ?1)`;
}

/**
 * Drop pictures nobody reported for long, pending ones past their time, and the pictures no row
 * uses. The map art index's triggers mark it dirty when this drops a row it lists (ADR-055)
 * @param database - Database
 * @param now - Current time in unix seconds
 */
async function deleteOldMapArt(database: D1Database, now: number): Promise<void> {
    const nowMs = now * 1000;
    await database.batch([
        database.prepare('DELETE FROM map_art WHERE reported_at < ?1').bind(nowMs - PUBLISHED_TTL_MS),
        database.prepare('DELETE FROM map_art_pending WHERE reported_at < ?1').bind(nowMs - PENDING_TTL_MS),
        database.prepare('DELETE FROM map_bundle WHERE reported_at < CASE pending WHEN 0 THEN ?1 ELSE ?2 END')
            .bind(nowMs - PUBLISHED_TTL_MS, nowMs - PENDING_TTL_MS),
        database.prepare('DELETE FROM map_place WHERE reported_at < CASE pending WHEN 0 THEN ?1 ELSE ?2 END')
            .bind(nowMs - PUBLISHED_TTL_MS, nowMs - PENDING_TTL_MS),
        database.prepare(`DELETE FROM map_gallery WHERE reported_at < CASE pending WHEN 0 THEN ?1 ELSE ?2 END
            AND NOT ${seenLately('map_gallery.hash')}`).bind(nowMs - PUBLISHED_TTL_MS, nowMs - PENDING_TTL_MS),
        // A shown piece laid out by hand stays while its maps do: nobody may report its frames
        database.prepare(`DELETE FROM map_piece WHERE reported_at < CASE pending WHEN 1 THEN ?2 ELSE ?1 END
            AND NOT (by_hand = 1 AND pending = 0) AND NOT ${seenLately('map_piece.key')}`).bind(nowMs - PUBLISHED_TTL_MS, nowMs - PENDING_TTL_MS),
        database.prepare('DELETE FROM map_piece_cell WHERE key NOT IN (SELECT key FROM map_piece)'),
        database.prepare('DELETE FROM map_place WHERE key NOT IN (SELECT hash FROM map_gallery) AND key NOT IN (SELECT key FROM map_piece)'),
        database.prepare(`DELETE FROM map_picture WHERE hash NOT IN (SELECT hash FROM map_art)
            AND hash NOT IN (SELECT hash FROM map_art_pending) AND hash NOT IN (SELECT hash FROM map_gallery)
            AND hash NOT IN (SELECT hash FROM map_piece_cell)`),
        // A dropped picture leaves its group made by hand (the log keeps it), and an empty group goes
        database.prepare('DELETE FROM map_group_member WHERE map NOT IN (SELECT hash FROM map_picture)'),
        database.prepare('DELETE FROM map_group WHERE id NOT IN (SELECT group_id FROM map_group_member)'),
        // And its near copies, and the stack made by hand of a photo gone (a picture, or a larger picture)
        database.prepare('DELETE FROM map_twin WHERE a NOT IN (SELECT hash FROM map_picture) OR b NOT IN (SELECT hash FROM map_picture)'),
        database.prepare(`DELETE FROM map_stack_member WHERE photo NOT IN (SELECT hash FROM map_picture)
            AND photo NOT IN (SELECT key FROM map_piece)`),
    ]);
}

/**
 * The daily retention run, in the order it always ran
 * @param database - Database
 * @param now - Current time in unix seconds
 */
export async function runRetention(database: D1Database, now: number): Promise<void> {
    await deleteGoneTrades(database, now);
    await applyRetention(database, now);
    await deleteOldMapArt(database, now);
}
