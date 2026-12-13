/**
 * A watchlist entry (ADR-030, ADR-035): what the favorites store keeps and
 * device sync carries.
 *
 * @module favorites/favorite-item
 */

/**
 * A favorited item the user wants to watch for price drops.
 * Items are identified by normalized (lowercase) result item name.
 * Fields of earlier versions (`maxDeviation`, `targetPrice`) load and save unchanged, unused (ADR-035).
 */
export interface FavoriteItem {
    /** Normalized item name (lowercase) */
    readonly itemName: string;
    /** Timestamp when added (for sort order) */
    readonly addedAt: number;
    /** Whether a drop of its cheapest price raises an alert; on unless false (ADR-035) */
    readonly alert?: boolean | undefined;
}
