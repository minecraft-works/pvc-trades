/**
 * Pure helpers for revealing a saved map art picture in the Map Art view
 * without losing the player's place: finding which listed photo holds the
 * saved piece (even when stacked behind a near copy) and computing the
 * vertical scroll delta needed to bring it inside the clear band between
 * the sticky top bars and the bottom Arrange bar.
 *
 * @module map-art/map-art-reveal
 */

import type { GalleryPicture } from './map-art-index.js';

/** Vertical bounds of a box in viewport coordinates (px) */
export interface VerticalBand {
    readonly top: number;
    readonly bottom: number;
}

/**
 * Find the index of the listed photo that is, or stacks, the saved picture
 * @param listed - The photos shown on the page, in order
 * @param hash - The saved picture's hash or piece key
 * @returns Its index in `listed`, or `-1` when not listed
 */
export function findPhotoIndex(listed: readonly GalleryPicture[], hash: string): number {
    return listed.findIndex(picture => picture.hash === hash
        || (picture.stack?.copies.some(copy => copy.hash === hash) ?? false));
}

/**
 * Vertical scroll delta (px) to bring an item clearly inside the visible band
 * between the top bars and the bottom Arrange bar. Returns `0` when the item
 * is already completely inside the band so the page stays put.
 * @param item - The item's viewport rect (`top`, `bottom`)
 * @param band - The clear viewport band (`top`, `bottom`)
 * @returns Pixels to add to `scrollY` (negative scrolls up, positive scrolls down, `0` keeps place)
 */
export function scrollDeltaToReveal(item: VerticalBand, band: VerticalBand): number {
    if (item.top >= band.top && item.bottom <= band.bottom) { return 0; }
    const itemHeight = item.bottom - item.top;
    const bandHeight = band.bottom - band.top;
    if (itemHeight >= bandHeight) { return Math.round(item.top - band.top); }
    const itemCenter = (item.top + item.bottom) / 2;
    const bandCenter = (band.top + band.bottom) / 2;
    return Math.round(itemCenter - bandCenter);
}
