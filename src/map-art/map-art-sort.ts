/**
 * The orders of the Map Art page's photos (ADR-049 section 10): newest found,
 * name, last seen, first found, size, and similar (by colour, section 14, in
 * groups, some made by hand: section 15). Pure; the page keeps the choice.
 *
 * @module map-art/map-art-sort
 */

import { type PhotoGroup, similarGroups } from './map-art-grouping.js';
import { type GalleryPicture, photoMaps } from './map-art-index.js';
import type { MapSignature } from './map-art-signature.js';
import { photoColors, type SimilarPath, similarPath } from './map-art-similarity.js';

/** How the photos are ordered */
export type MapArtSort = 'newest' | 'name' | 'last-seen' | 'first-seen' | 'size' | 'similar';

/** The orders, as the page offers them */
export const MAP_ART_SORTS: readonly { readonly value: MapArtSort; readonly label: string }[] = [
    { value: 'newest', label: 'Newest' },
    { value: 'name', label: 'Name' },
    { value: 'last-seen', label: 'Last seen' },
    { value: 'first-seen', label: 'First seen' },
    { value: 'size', label: 'Size' },
    { value: 'similar', label: 'Similar' },
];

/** Compares two photos */
type Compare = (a: GalleryPicture, b: GalleryPicture) => number;

const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * When a picture was last seen: its newest item frame, else when it was last sent
 * @param picture - The picture
 * @returns Unix seconds
 */
function lastSeen(picture: GalleryPicture): number {
    return Math.max(picture.at, ...picture.places.map(place => place.at ?? 0));
}

/**
 * How many maps a picture is: a larger picture's filled frames, else 1
 * @param picture - The picture
 * @returns Its maps
 */
function mapCount(picture: GalleryPicture): number {
    return picture.piece ? picture.piece.cells.filter(cell => cell !== undefined).length : 1;
}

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

const COMPARE: Readonly<Record<Exclude<MapArtSort, 'similar'>, Compare>> = {
    'newest': (a, b) => b.first - a.first,
    'name': byName,
    'last-seen': (a, b) => lastSeen(b) - lastSeen(a),
    'first-seen': (a, b) => a.first - b.first,
    'size': (a, b) => mapCount(b) - mapCount(a),
};

/** The last Similar order, for the signatures and photos it was made of: drawing the cards again doesn't redo it */
let lastSimilar: { readonly signatures: ReadonlyMap<string, MapSignature>; readonly key: string; readonly path: SimilarPath<GalleryPicture> } | undefined;

/** The groups made by hand: the group of each map in one, by map hash */
export type HandGroups = ReadonlyMap<string, string>;

/**
 * The Similar order, starting from the newest
 * @param pictures - The pictures
 * @param signatures - The maps' colour signatures
 * @returns The order, made once for these photos
 */
function similar(pictures: readonly GalleryPicture[], signatures: ReadonlyMap<string, MapSignature>): SimilarPath<GalleryPicture> {
    const newest = sortPictures(pictures, 'newest');
    const key = newest.map(picture => picture.hash).join(',');
    if (lastSimilar?.signatures !== signatures || lastSimilar.key !== key) {
        lastSimilar = { signatures, key, path: similarPath(newest, picture => photoColors(picture, signatures)) };
    }
    // The photos as they are now (their sales change), in the kept order
    const byHash = new Map(newest.map(picture => [picture.hash, picture]));
    return { ...lastSimilar.path, photos: lastSimilar.path.photos.map(picture => byHash.get(picture.hash) ?? picture) };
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
 * The photos in an order, in groups: one group, but by Similar each group of
 * like photos (found by colour, or made by hand) starts a new line
 * @param pictures - The pictures
 * @param sort - The order
 * @param similarity - For the Similar order: the maps' colour signatures (without them it is the newest first) and the groups made by hand
 * @param similarity.signatures - The maps' colour signatures
 * @param similarity.handGroups - The groups made by hand
 * @returns The groups, none empty
 */
export function groupPictures(
    pictures: readonly GalleryPicture[],
    sort: MapArtSort,
    similarity: { readonly signatures?: ReadonlyMap<string, MapSignature> | undefined; readonly handGroups?: HandGroups | undefined } = {},
): readonly PhotoGroup<GalleryPicture>[] {
    const { signatures, handGroups = new Map<string, string>() } = similarity;
    if (sort === 'similar' && signatures) { return similarGroups(similar(pictures, signatures), picture => handGroupOf(picture, handGroups)); }
    const sorted = sortPictures(pictures, sort);
    return sorted.length > 0 ? [{ photos: sorted, colors: [] }] : [];
}

/**
 * The photos in an order; ties go by name, then the newest sent
 * @param pictures - The pictures
 * @param sort - The order
 * @param signatures - The maps' colour signatures, for the Similar order; without them it is the newest first
 * @returns A sorted copy
 */
export function sortPictures(pictures: readonly GalleryPicture[], sort: MapArtSort, signatures?: ReadonlyMap<string, MapSignature>): readonly GalleryPicture[] {
    if (sort === 'similar') { return signatures ? similar(pictures, signatures).photos : sortPictures(pictures, 'newest'); }
    const compare = COMPARE[sort];
    return pictures.toSorted((a, b) => compare(a, b) || byName(a, b) || b.at - a.at || a.hash.localeCompare(b.hash));
}

/**
 * Read a stored order
 * @param stored - What was kept, if anything
 * @returns The order, newest when unknown
 */
export function parseSort(stored: string | null | undefined): MapArtSort {
    return MAP_ART_SORTS.find(({ value }) => value === stored)?.value ?? 'newest';
}
