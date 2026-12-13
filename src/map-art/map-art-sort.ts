/**
 * The orders of the Map Art page's photos (ADR-049 section 10): newest found,
 * name, last seen, first found, size, and similar (by colour, section 14).
 * Pure; the page keeps the choice.
 *
 * @module map-art/map-art-sort
 */

import type { GalleryPicture } from './map-art-index.js';
import type { MapSignature } from './map-art-signature.js';
import { photoColors, similarGroups } from './map-art-similarity.js';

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

/** The last Similar groups, for the signatures and photos they were made of: drawing the cards again doesn't redo them */
let lastSimilar: { readonly signatures: ReadonlyMap<string, MapSignature>; readonly key: string; readonly groups: readonly (readonly GalleryPicture[])[] } | undefined;

/**
 * The photos in the Similar order, in groups, starting from the newest
 * @param pictures - The pictures
 * @param signatures - The maps' colour signatures
 * @returns The groups
 */
function similar(pictures: readonly GalleryPicture[], signatures: ReadonlyMap<string, MapSignature>): readonly (readonly GalleryPicture[])[] {
    const newest = sortPictures(pictures, 'newest');
    const key = newest.map(picture => picture.hash).join(',');
    if (lastSimilar?.signatures !== signatures || lastSimilar.key !== key) {
        lastSimilar = { signatures, key, groups: similarGroups(newest, picture => photoColors(picture, signatures)) };
    }
    // The photos as they are now (their sales change), in the kept order
    const byHash = new Map(newest.map(picture => [picture.hash, picture]));
    return lastSimilar.groups.map(group => group.flatMap((picture) => {
        const current = byHash.get(picture.hash);
        return current ? [current] : [];
    }));
}

/**
 * The photos in an order, in groups: one group, but by Similar each group of like photos starts a new line
 * @param pictures - The pictures
 * @param sort - The order
 * @param signatures - The maps' colour signatures, for the Similar order; without them it is the newest first
 * @returns The groups, none empty
 */
export function groupPictures(pictures: readonly GalleryPicture[], sort: MapArtSort, signatures?: ReadonlyMap<string, MapSignature>): readonly (readonly GalleryPicture[])[] {
    if (sort === 'similar' && signatures) { return similar(pictures, signatures); }
    const sorted = sortPictures(pictures, sort);
    return sorted.length > 0 ? [sorted] : [];
}

/**
 * The photos in an order; ties go by name, then the newest sent
 * @param pictures - The pictures
 * @param sort - The order
 * @param signatures - The maps' colour signatures, for the Similar order; without them it is the newest first
 * @returns A sorted copy
 */
export function sortPictures(pictures: readonly GalleryPicture[], sort: MapArtSort, signatures?: ReadonlyMap<string, MapSignature>): readonly GalleryPicture[] {
    if (sort === 'similar') { return signatures ? similar(pictures, signatures).flat() : sortPictures(pictures, 'newest'); }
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
