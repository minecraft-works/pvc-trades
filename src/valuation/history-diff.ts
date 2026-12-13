/**
 * Price History Diff
 *
 * The price history stores a step series per pair: a row holds until the
 * next row of the same pair (ADR-029). So a snapshot only writes the pairs
 * whose numbers moved, which keeps the database writes far below the quota.
 *
 * @module valuation/history-diff
 */

import { HISTORY_SNAPSHOT } from '../constants/history-snapshot.js';
import { getPairKey } from './item-identity.js';
import type { MarketRow } from './market-summary.js';

/**
 * Index rows by pair
 * @param rows - Market rows
 * @returns Rows keyed by {@link getPairKey}
 */
export function indexRows(rows: readonly MarketRow[]): ReadonlyMap<string, MarketRow> {
    return new Map(rows.map(row => [getPairKey(row.item, row.currency), row]));
}

/**
 * Whether a pair moved enough to record it again
 * @param before - Latest recorded row
 * @param after - Current row
 * @param epsilon - Smallest relative median move that counts
 * @returns True when the median moved more than epsilon, or min, offers or shops changed
 */
function hasChanged(before: MarketRow, after: MarketRow, epsilon: number): boolean {
    if (before.median === undefined || after.median === undefined) { return before.median !== after.median; }
    return Math.abs(after.median - before.median) > epsilon * Math.abs(before.median)
        || before.min !== after.min
        || before.offers !== after.offers
        || before.shops !== after.shops;
}

/**
 * The rows to write for a new snapshot: new pairs, pairs whose median moved
 * more than {@link HISTORY_SNAPSHOT.MEDIAN_EPSILON} or whose min, offers or
 * shops changed, and pairs that vanished (offers 0, no median). Stock is not
 * compared: it changes with every purchase.
 *
 * @param previous - Latest recorded row per pair, see {@link indexRows}
 * @param next - Current market rows
 * @param epsilon - Smallest relative median move that counts
 * @returns Rows to write
 *
 * @example
 * diffSnapshot(indexRows([{ item: 'elytra', currency: 'diamond', median: 14, ... }]), [])
 * // [{ item: 'elytra', currency: 'diamond', median: undefined, min: undefined, offers: 0, shops: 0 }]
 */
export function diffSnapshot(
    previous: ReadonlyMap<string, MarketRow>,
    next: readonly MarketRow[],
    epsilon: number = HISTORY_SNAPSHOT.MEDIAN_EPSILON
): readonly MarketRow[] {
    const changed: MarketRow[] = [];
    const seen = new Set<string>();
    for (const row of next) {
        const key = getPairKey(row.item, row.currency);
        seen.add(key);
        const before = previous.get(key);
        if (!before || hasChanged(before, row, epsilon)) { changed.push(row); }
    }
    for (const [key, before] of previous) {
        if (seen.has(key) || before.median === undefined) { continue; }
        changed.push({ item: before.item, currency: before.currency, median: undefined, min: undefined, offers: 0, shops: 0 });
    }
    return changed;
}
