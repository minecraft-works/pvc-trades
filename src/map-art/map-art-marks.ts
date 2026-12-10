/**
 * Whether players sent pictures of the map art a trade gives (ADR-049), so
 * its row offers the details that show them: a plain map has no lore or
 * enchantments to show otherwise. Only the check is in the initial bundle;
 * the lazy history updates replace it once the map art index is in
 * (app/history-updates.ts, `findMapArt` in map-art-index.ts).
 *
 * @module map-art/map-art-marks
 */

import type { Trade } from '../types.js';

// Until the index is in, no row has pictures
let check = (_trade: Readonly<Trade>): boolean => false;

/**
 * Replace the check, once the map art index is in
 * @param next - Whether a trade's map art has pictures
 */
export function setMapArtCheck(next: (trade: Readonly<Trade>) => boolean): void {
    check = next;
}

/**
 * Whether players sent pictures of what a trade gives
 * @param trade - The trade
 * @returns True when its details can show them
 */
export function hasMapArt(trade: Readonly<Trade>): boolean {
    return check(trade);
}
