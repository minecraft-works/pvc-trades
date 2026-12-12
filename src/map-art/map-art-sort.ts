/**
 * The orders of the Map Art page's photos (ADR-049 section 10): newest found,
 * name, last seen, first found and size. Pure; the page keeps the choice.
 *
 * @module map-art/map-art-sort
 */

import type { GalleryPicture } from './map-art-index.js';

/** How the photos are ordered */
export type MapArtSort = 'newest' | 'name' | 'last-seen' | 'first-seen' | 'size';

/** The orders, as the page offers them */
export const MAP_ART_SORTS: readonly { readonly value: MapArtSort; readonly label: string }[] = [
    { value: 'newest', label: 'Newest' },
    { value: 'name', label: 'Name' },
    { value: 'last-seen', label: 'Last seen' },
    { value: 'first-seen', label: 'First seen' },
    { value: 'size', label: 'Size' },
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

const COMPARE: Readonly<Record<MapArtSort, Compare>> = {
    'newest': (a, b) => b.first - a.first,
    'name': byName,
    'last-seen': (a, b) => lastSeen(b) - lastSeen(a),
    'first-seen': (a, b) => a.first - b.first,
    'size': (a, b) => mapCount(b) - mapCount(a),
};

/**
 * The photos in an order; ties go by name, then the newest sent
 * @param pictures - The pictures
 * @param sort - The order
 * @returns A sorted copy
 */
export function sortPictures(pictures: readonly GalleryPicture[], sort: MapArtSort): readonly GalleryPicture[] {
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
