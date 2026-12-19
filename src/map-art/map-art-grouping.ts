/**
 * The groups of the Map Art page's Similar order (ADR-049 sections 14 and
 * 15): the path (map-art-similarity.ts) is cut where it jumps far, and the
 * groups trusted players made by hand take their photos out of it. A
 * hand-made group stands where its first photo would be in the order, so
 * the groups stay in order of looks; the photos nobody grouped (the unsorted
 * ones) are grouped automatically. Each group has its main colours, for the
 * line that sets it apart. Pure; lazy, with the page.
 *
 * @module map-art/map-art-grouping
 */

import { MAP_COLOR_COUNT } from '../contracts/map-colors.js';
import type { SimilarPath } from './map-art-similarity.js';

/** A step shorter than this share of all steps never starts a group (on the server's pictures: the stockings stay on one line) */
const SHORT_STEPS = 0.6;

/** Fewest photos an automatic group has; shorter runs between groups go together as one mixed group */
const MIN_GROUP = 3;

/** Main colours shown per group */
const MAIN_COLORS = 4;

/** A group of photos */
export interface PhotoGroup<T> {
    readonly photos: readonly T[];
    /** A group made by hand: its id; automatic groups have none */
    readonly id?: string;
    /** Its most common colours, as map colour indices, most common first */
    readonly colors: readonly number[];
}

/**
 * The first photos of a page of groups, in their order: the groups they
 * fill, the last one cut short (what a batch of the gallery draws)
 * @param groups - The groups, in order
 * @param count - How many photos
 * @returns The groups up to that photo
 */
export function firstPhotos<T>(groups: readonly PhotoGroup<T>[], count: number): readonly PhotoGroup<T>[] {
    let left = count;
    return groups.flatMap((group) => {
        if (left <= 0) { return []; }
        const photos = group.photos.slice(0, left);
        left -= photos.length;
        return [photos.length === group.photos.length ? group : { ...group, photos }];
    });
}

/**
 * The step length that splits the steps best into short (within a group) and
 * long (between groups): Otsu's threshold, the least spread within the two
 * classes, but never below the {@link SHORT_STEPS} quantile (most steps are within groups)
 * @param steps - Step lengths
 * @returns Longer steps start a new group
 */
function cutLength(steps: readonly number[]): number {
    const sorted = steps.toSorted((a, b) => a - b);
    const total = sorted.reduce((sum, step) => sum + step, 0);
    const squares = sorted.reduce((sum, step) => sum + step * step, 0);
    let [sum, square, best, cut] = [0, 0, Number.POSITIVE_INFINITY, sorted.at(-1) ?? 0];
    for (const [at, step] of sorted.slice(0, -1).entries()) {
        sum += step;
        square += step * step;
        const [short, long] = [at + 1, sorted.length - at - 1];
        // Spread within each class: sum of squares less the square of the sum over its size
        const spread = square - sum * sum / short + (squares - square) - (total - sum) ** 2 / long;
        if (spread < best) { [best, cut] = [spread, (step + (sorted[at + 1] ?? step)) / 2]; }
    }
    return Math.max(cut, sorted[Math.floor(sorted.length * SHORT_STEPS)] ?? 0);
}

/**
 * Cut a run of photos into groups at steps longer than a length: a run of
 * fewer than {@link MIN_GROUP} goes with the runs like it around it, as one
 * mixed group, so no line holds a single photo
 * @param steps - The steps between consecutive photos (one fewer than the photos)
 * @param length - Longer steps start a group
 * @returns Where each group starts
 */
function groupStarts(steps: readonly number[], length: number): readonly number[] {
    const count = steps.length + 1;
    const cuts = [0, ...steps.flatMap((step, at) => (step > length ? [at + 1] : [])), count];
    const starts: number[] = [];
    let mixed = false;
    for (const [at, start] of cuts.slice(0, -1).entries()) {
        const long = (cuts[at + 1] ?? count) - start >= MIN_GROUP;
        if (long || !mixed) { starts.push(start); }
        mixed = !long;
    }
    // A mixed group still too short (between two groups) goes with the group before it, the first with the next
    const sizeOf = (at: number): number => (starts[at + 1] ?? count) - (starts[at] ?? 0);
    const kept = starts.filter((_start, at) => at === 0 || sizeOf(at) >= MIN_GROUP);
    return kept.length > 1 && (kept[1] ?? 0) < MIN_GROUP ? [0, ...kept.slice(2)] : kept;
}

/**
 * The most common colours of some photos
 * @param path - The order, with each photo's colours
 * @param places - The photos' places in it
 * @returns Colour indices, most common first
 */
function mainColors<T>(path: SimilarPath<T>, places: readonly number[]): readonly number[] {
    const shares = new Float64Array(MAP_COLOR_COUNT);
    for (const place of places) {
        const blurred = path.colors[place]?.parts[0];
        if (!blurred) { continue; }
        for (const [at, index] of blurred.indices.entries()) { shares[index] = (shares[index] ?? 0) + (blurred.roots[at] ?? 0) ** 2; }
    }
    return [...shares.keys()].filter(index => (shares[index] ?? 0) > 0)
        .toSorted((a, b) => (shares[b] ?? 0) - (shares[a] ?? 0)).slice(0, MAIN_COLORS);
}

/**
 * The automatic groups of the photos nobody grouped
 * @param path - The order
 * @param free - Their places in it, in order
 * @returns Each group's places
 */
function automaticGroups<T>(path: SimilarPath<T>, free: readonly number[]): readonly (readonly number[])[] {
    const signedFree = free.filter(place => place < path.signed);
    const unsigned = free.filter(place => place >= path.signed);
    const allSteps = Array.from({ length: Math.max(0, path.signed - 1) }, (_unused, at) => path.distance(at, at + 1));
    const steps = signedFree.slice(1).map((place, at) => path.distance(signedFree[at] ?? 0, place));
    const starts = signedFree.length > 0 ? groupStarts(steps, cutLength(allSteps)) : [];
    const groups = starts.map((start, at) => signedFree.slice(start, starts[at + 1] ?? signedFree.length));
    return unsigned.length > 0 ? [...groups, unsigned] : groups;
}

/**
 * The photos of the Similar order in groups: those grouped by hand together,
 * where their first photo stands; the others (unsorted) grouped automatically
 * @param path - The Similar order
 * @param handGroupOf - The hand-made group a photo is in, if any
 * @returns The groups, in order, none empty
 */
export function similarGroups<T>(path: SimilarPath<T>, handGroupOf: (photo: T) => string | undefined): readonly PhotoGroup<T>[] {
    const byHand = new Map<string, number[]>();
    const free: number[] = [];
    for (const [place, photo] of path.photos.entries()) {
        const id = handGroupOf(photo);
        if (id === undefined) {
            free.push(place);
        } else {
            byHand.set(id, [...(byHand.get(id) ?? []), place]);
        }
    }
    const groups = [
        ...automaticGroups(path, free).map(places => ({ places })),
        ...[...byHand].map(([id, places]) => ({ places, id })),
    ].toSorted((a, b) => (a.places[0] ?? 0) - (b.places[0] ?? 0));
    return groups.map(({ places, ...hand }) => ({
        ...hand,
        photos: places.flatMap((place) => {
            const photo = path.photos[place];
            return photo === undefined ? [] : [photo];
        }),
        colors: mainColors(path, places),
    }));
}
