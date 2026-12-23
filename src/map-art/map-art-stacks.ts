/**
 * Near copies of map art stacked on the Map Art page (ADR-049 section 17):
 * photos that show the same picture but for a few pixels show as one photo
 * with its copies behind it, the oldest (the original) in front. Two photos
 * of one shape, their maps turned alike, differ by the pixels their maps
 * differ in (the pairs the snapshot job found, map-art-twins.ts), as a share
 * of all their pixels; a stack holds only photos within 1 % of each other,
 * so a run of signs one letter apart doesn't become one stack. A trusted
 * player can stack photos by hand, or set one apart; those win. Pure; lazy,
 * with the page.
 *
 * @module map-art/map-art-stacks
 */

import { MAP_ART_APART } from '../contracts/map-art-reports.js';
import { MAP_PICTURE_BYTES } from '../contracts/map-colors.js';
import type { GalleryPicture, MapArtPiece } from './map-art-index.js';
import type { Twins } from './map-art-twins.js';

/** Most share of their pixels two photos differ in to stack (on the server's pictures: recaptured aerial maps, a signature added; a sign's changed letter is about as small) */
const STACK_LIMIT = 0.01;

/** The stacks made by hand: each photo's stack (its hash, or a larger picture's key), or {@link MAP_ART_APART} */
export type HandStacks = ReadonlyMap<string, string>;

/**
 * A photo's maps as a layout: a picture is one map, unturned
 * @param photo - The photo
 * @returns Its layout
 */
export function photoLayout(photo: GalleryPicture): MapArtPiece {
    return photo.piece ?? { width: 1, height: 1, cells: [{ hash: photo.hash, rotation: 0 }] };
}

/**
 * How many pixels two squares of photos differ in
 * @param cell - A square of one photo
 * @param other - The same square of the other
 * @param twins - The near copies
 * @returns The pixels; 'empty' for two empty squares; undefined when they can't be near copies
 */
function squareDifference(cell: MapArtPiece['cells'][number], other: MapArtPiece['cells'][number], twins: Twins): number | 'empty' | undefined {
    if (!cell || !other) { return (cell ?? other) ? undefined : 'empty'; }
    if (cell.rotation !== other.rotation) { return undefined; }
    return cell.hash === other.hash ? 0 : twins.get(cell.hash)?.get(other.hash);
}

/**
 * How much two photos differ: the pixels their maps differ in, as a share of
 * their pixels. Only photos of one shape, with the same squares empty and
 * each map turned alike, compare
 * @param a - A photo
 * @param b - Another
 * @param twins - The near copies
 * @returns The share, 0 to 1; undefined when they aren't near copies at all
 */
export function photoDifference(a: GalleryPicture, b: GalleryPicture, twins: Twins): number | undefined {
    const [first, second] = [photoLayout(a), photoLayout(b)];
    if (first.width !== second.width || first.height !== second.height) { return undefined; }
    let [pixels, maps] = [0, 0];
    for (const [at, cell] of first.cells.entries()) {
        const differ = squareDifference(cell, second.cells[at], twins);
        if (differ === undefined) { return undefined; }
        if (differ === 'empty') { continue; }
        pixels += differ;
        maps++;
    }
    return maps === 0 ? undefined : pixels / (maps * MAP_PICTURE_BYTES);
}

/**
 * Older first: found first, then sent first
 * @param a - A photo
 * @param b - Another
 * @returns Their order
 */
function olderFirst(a: GalleryPicture, b: GalleryPicture): number {
    return a.first - b.first || a.at - b.at || a.hash.localeCompare(b.hash);
}

/**
 * What a photo is filed under to find its possible near copies: its shape and a map
 * @param photo - The photo
 * @param hash - Its first map, or a near copy of it
 * @returns The key
 */
function keyOf(photo: GalleryPicture, hash: string): string {
    const { width, height } = photoLayout(photo);
    return `${String(width)}x${String(height)}:${hash}`;
}

/**
 * A photo's first map
 * @param photo - The photo
 * @returns Its hash; '' for a photo without maps
 */
function firstMap(photo: GalleryPicture): string {
    return photoLayout(photo).cells.find(cell => cell !== undefined)?.hash ?? '';
}

/**
 * The pairs of photos within the limit, closest first: only photos whose first
 * maps are the same or near copies can be, so only those are compared
 * @param photos - The photos
 * @param twins - The near copies
 * @returns Pairs of places and their share
 */
function closePairs(photos: readonly GalleryPicture[], twins: Twins): readonly (readonly [number, number, number])[] {
    const byKey = new Map<string, number[]>();
    for (const [place, photo] of photos.entries()) {
        const key = keyOf(photo, firstMap(photo));
        byKey.set(key, [...(byKey.get(key) ?? []), place]);
    }
    const later = (place: number, photo: GalleryPicture): readonly number[] => {
        const first = firstMap(photo);
        return [first, ...(twins.get(first)?.keys() ?? [])].flatMap(hash => byKey.get(keyOf(photo, hash)) ?? []).filter(other => other > place);
    };
    const pairs = [...photos.entries()].flatMap(([place, photo]) => later(place, photo).flatMap((other) => {
        const share = photoDifference(photo, photos[other] ?? photo, twins);
        return share !== undefined && share <= STACK_LIMIT ? [[place, other, share] as const] : [];
    }));
    return pairs.toSorted((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]);
}

/**
 * The automatic stacks: the closest pairs first, a stack taking a photo only
 * when it is within the limit of every photo in it
 * @param photos - The photos nobody stacked by hand
 * @param twins - The near copies
 * @returns Each stack's places; a photo alone is a stack of one
 */
function automaticStacks(photos: readonly GalleryPicture[], twins: Twins): readonly (readonly number[])[] {
    const pairs = closePairs(photos, twins);
    const close = new Set(pairs.map(([a, b]) => `${String(a)},${String(b)}`));
    const near = (a: number, b: number): boolean => close.has(a < b ? `${String(a)},${String(b)}` : `${String(b)},${String(a)}`);
    const stackOf = photos.map((_photo, place) => [place]);
    for (const [a, b] of pairs) {
        const [first = [], second = []] = [stackOf[a], stackOf[b]];
        if (first === second || !first.every(x => second.every(y => near(x, y)))) { continue; }
        const merged = [...first, ...second];
        for (const place of merged) { stackOf[place] = merged; }
    }
    return [...new Set(stackOf)];
}

/**
 * The photos with their near copies stacked: each stack as its oldest photo,
 * the others behind it; those stacked or set apart by hand as a trusted player
 * said
 * @param photos - The photos shown
 * @param twins - The near copies
 * @param hand - The stacks made by hand
 * @returns One photo per stack, in the order of the photos given
 */
export function stackPhotos(photos: readonly GalleryPicture[], twins: Twins, hand: HandStacks = new Map<string, string>()): readonly GalleryPicture[] {
    const place = new Map(photos.map((photo, at) => [photo.hash, at]));
    const free = photos.filter(photo => !hand.has(photo.hash));
    const byHand = new Map<string, GalleryPicture[]>();
    for (const photo of photos) {
        const id = hand.get(photo.hash);
        // Each photo set apart is a stack of its own
        const key = id === MAP_ART_APART ? `${MAP_ART_APART}:${photo.hash}` : id;
        if (key !== undefined) { byHand.set(key, [...(byHand.get(key) ?? []), photo]); }
    }
    const stacks = [
        ...automaticStacks(free, twins).map(places => ({ photos: places.flatMap(at => free[at] ?? []), byHand: false })),
        ...[...byHand.values()].map(members => ({ photos: members, byHand: true })),
    ];
    return stacks.map(({ photos: members, byHand: madeByHand }) => {
        const [front, ...copies] = members.toSorted(olderFirst);
        const at = Math.min(...members.map(photo => place.get(photo.hash) ?? 0));
        return { at, photo: front && (copies.length > 0 || madeByHand ? { ...front, stack: { copies, byHand: madeByHand } } : front) };
    }).toSorted((a, b) => a.at - b.at).flatMap(({ photo }) => photo ?? []);
}

/**
 * The photos of a stack, the front one first, each without the stack
 * @param photo - A photo, stacked or not
 * @returns It and its copies
 */
export function stackOf(photo: GalleryPicture): readonly GalleryPicture[] {
    return [{ ...photo, stack: undefined }, ...(photo.stack?.copies ?? [])];
}
