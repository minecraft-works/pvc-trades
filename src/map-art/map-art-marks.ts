/**
 * Whether players sent pictures of the map art a trade gives (ADR-049), so
 * its row offers the details that show them: a plain map has no lore or
 * enchantments to show otherwise. Only this check is in the initial bundle;
 * the lazy history updates replace `has` once the map art index is in
 * (map-art/map-art-rows.ts, `findMapArt` in map-art-index.ts).
 *
 * @module map-art/map-art-marks
 */

import type { Trade } from '../types.js';

/** The rows' check: no row has pictures until the index is in */
export const mapArtMarks: { has: (trade: Readonly<Trade>) => boolean } = { has: () => false };
