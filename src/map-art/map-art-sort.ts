/**
 * The order of the Map Art view's photos (ADR-049 sections 10, 14 and 15):
 * by colour (like pictures side by side in groups, some made by hand, the
 * groups ordered along their first eigenvector in colour space; newest first
 * until the colours are in), by last added (newest first), or by size (largest
 * wall in maps first). Pure; the view loads the colours.
 *
 * @module map-art/map-art-sort
 */

import { type PhotoGroup, similarGroups } from './map-art-grouping.js';
import { type GalleryPicture, photoMaps } from './map-art-index.js';
import type { MapSignature } from './map-art-signature.js';
import { photoColors, type SimilarPath, similarPath } from './map-art-similarity.js';

/** How the Map Art view orders its photos */
export type ArtSort = 'color' | 'newest' | 'size';

const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * By name, A to Z; unnamed pictures last
 * @param a - A picture
 * @param b - Another
 * @returns Their order
 */
function byName(a: GalleryPicture, b: GalleryPicture): number {
    if (!a.name || !b.name) { return Number(!a.name) - Number(!b.name); }
    return names.compare(a.name, b.name);
}

/**
 * Compare two pictures by newest found first; ties by name, then newest sent
 * @param a - A picture
 * @param b - Another
 * @returns Their order
 */
function compareNewest(a: GalleryPicture, b: GalleryPicture): number {
    return b.first - a.first || byName(a, b) || b.at - a.at || a.hash.localeCompare(b.hash);
}

/**
 * The newest found first; ties by name, then the newest sent
 * @param pictures - The pictures
 * @returns A sorted copy
 */
export function newestFirst(pictures: readonly GalleryPicture[]): readonly GalleryPicture[] {
    return pictures.toSorted(compareNewest);
}

/**
 * A picture's grid area in maps (`width × height`, 1 for a single map)
 * @param picture - The picture
 * @returns Area in maps
 */
function pictureArea(picture: GalleryPicture): number {
    return picture.piece ? picture.piece.width * picture.piece.height : 1;
}

/**
 * A picture's filled map count (1 for a single map)
 * @param picture - The picture
 * @returns Number of non-empty cells
 */
function pictureMapCount(picture: GalleryPicture): number {
    return picture.piece ? picture.piece.cells.filter(Boolean).length : 1;
}

/**
 * Largest pictures first (grid area in maps, then filled map count, then newest added)
 * @param pictures - The pictures
 * @returns A sorted copy
 */
export function largestFirst(pictures: readonly GalleryPicture[]): readonly GalleryPicture[] {
    return pictures.toSorted((a, b) => pictureArea(b) - pictureArea(a)
        || pictureMapCount(b) - pictureMapCount(a)
        || compareNewest(a, b));
}

/** The last few orders by colour, by the photos they were made of: switching the filter back and forth doesn't redo one */
let orders: ReadonlyMap<string, { readonly signatures: ReadonlyMap<string, MapSignature>; readonly path: SimilarPath<GalleryPicture> }> = new Map();

/** Orders kept: the filter's two choices, and a search or two */
const ORDERS_KEPT = 4;

/** The groups made by hand: the group of each map in one, by map hash */
export type HandGroups = ReadonlyMap<string, string>;

/**
 * The order by colour, starting from the newest
 * @param pictures - The pictures
 * @param signatures - The maps' colour signatures
 * @returns The order, made once for these photos
 */
function similar(pictures: readonly GalleryPicture[], signatures: ReadonlyMap<string, MapSignature>): SimilarPath<GalleryPicture> {
    const newest = newestFirst(pictures);
    const key = newest.map(picture => picture.hash).join(',');
    const found = orders.get(key);
    const kept = found?.signatures === signatures ? found : { signatures, path: similarPath(newest, picture => photoColors(picture, signatures)) };
    // The most recently used last; the oldest goes first
    orders = new Map([...[...orders].filter(([other]) => other !== key).slice(1 - ORDERS_KEPT), [key, kept]]);
    // The photos as they are now (their sales change), in the kept order
    const byHash = new Map(newest.map(picture => [picture.hash, picture]));
    return { ...kept.path, photos: kept.path.photos.map(picture => byHash.get(picture.hash) ?? picture) };
}

/**
 * The group made by hand a photo is in: the one most of its maps are in
 * @param picture - The photo
 * @param handGroups - The groups made by hand
 * @returns Its group's id, or undefined for a photo grouped automatically
 */
export function handGroupOf(picture: GalleryPicture, handGroups: HandGroups): string | undefined {
    const counts = new Map<string, number>();
    for (const hash of photoMaps(picture)) {
        const id = handGroups.get(hash);
        if (id !== undefined) { counts.set(id, (counts.get(id) ?? 0) + 1); }
    }
    return [...counts].toSorted(([idA, a], [idB, b]) => b - a || idA.localeCompare(idB))[0]?.[0];
}

/**
 * The photos ordered as chosen: by colour in groups (found by colour, or made
 * by hand), each starting a new line; by last added; or by size (largest first)
 * @param pictures - The pictures
 * @param similarity - The sort order, colour signatures and hand-made groups
 * @param similarity.sort - How to order the photos (default `'color'`)
 * @param similarity.signatures - The maps' colour signatures
 * @param similarity.handGroups - The groups made by hand
 * @returns The groups, none empty
 */
export function groupPictures(
    pictures: readonly GalleryPicture[],
    similarity: {
        readonly sort?: ArtSort | undefined;
        readonly signatures?: ReadonlyMap<string, MapSignature> | undefined;
        readonly handGroups?: HandGroups | undefined;
    } = {},
): readonly PhotoGroup<GalleryPicture>[] {
    const { sort = 'color', signatures, handGroups = new Map<string, string>() } = similarity;
    if (sort === 'color' && signatures) { return similarGroups(similar(pictures, signatures), picture => handGroupOf(picture, handGroups)); }
    const sorted = sort === 'size' ? largestFirst(pictures) : newestFirst(pictures);
    return sorted.length > 0 ? [{ photos: sorted, colors: [] }] : [];
}