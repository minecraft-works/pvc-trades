/**
 * The map art icon of a trade row (ADR-049): whether players sent the picture
 * of the map art a trade gives, what the icon does, and whether a trade sells\n * a picture (the search's picture filter). Only this is in the
 * initial bundle; the lazy history updates replace `has` and `open` once the
 * map art index is in (map-art/map-art-rows.ts).
 *
 * @module map-art/map-art-marks
 */

import type { Trade } from '../types.js';

/**
 * The rows' map art: `has` is true when its picture was sent, false for a map
 * nobody sent yet (a greyed icon), undefined when it isn't map art or the
 * index isn't in; `open` shows the pictures of a row's trade (by its key) large
 */
export const mapArtMarks: {
    has: (trade: Readonly<Trade>) => boolean | undefined;
    open: (tradeKey: string) => void;
    /** Whether a trade sells a picture (its hash, or a larger picture's key): none until the index is in */
    sells: (trade: Readonly<Trade>, key: string) => boolean;
} = {
    has: () => { /* not map art, until the index is in */ },
    open: () => { /* until the index is in */ },
    sells: () => false,
};