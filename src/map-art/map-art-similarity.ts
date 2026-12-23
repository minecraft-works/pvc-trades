/**
 * The Map Art page's Similar order (ADR-049 section 14): each photo followed
 * by the one most like it, by colour. A photo's colours come from its maps'
 * signatures (map-art-signature.ts): a larger picture adds up its maps, each
 * quarter of a map counted in the quarter of the picture it lies in, as
 * turned on the wall. Two photos differ by the Hellinger distance of their
 * blurred colours plus a quarter of that of their quarters' colours; the
 * order is a short path through them from the first photo (map-art-seriation.ts);
 * map-art-grouping.ts cuts it into groups.
 * Pure; lazy, with the page.
 *
 * @module map-art/map-art-similarity
 */

import { MAP_COLOR_COUNT } from '../contracts/map-colors.js';
import type { GalleryPicture } from './map-art-index.js';
import { shortPath } from './map-art-seriation.js';
import type { MapSignature, SignatureColor } from './map-art-signature.js';

/** How much the quarters' colours count against the blurred colours (the benchmark's best) */
const QUARTER_WEIGHT = 0.25;

/** Colours as square roots of their shares, so a dot product is the Bhattacharyya coefficient */
export interface Colors {
    readonly indices: Uint8Array;
    readonly roots: Float32Array;
}

/** A photo's colours: blurred, and per quarter (top left, top right, bottom left, bottom right) */
export interface PhotoColors {
    readonly parts: readonly Colors[];
}

/** For a map turned this many quarter turns clockwise: which of its own quarters lies at each quarter */
const TURNED_QUARTERS: readonly (readonly number[])[] = [[0, 1, 2, 3], [2, 0, 3, 1], [3, 2, 1, 0], [1, 3, 0, 2]];

/**
 * Add colours to a sum, as shares of one
 * @param sum - Shares by colour index
 * @param colors - A map's colours
 */
function addShares(sum: Float64Array, colors: readonly SignatureColor[]): void {
    const total = colors.reduce((all, { share }) => all + share, 0);
    for (const { index, share } of colors) { sum[index] = (sum[index] ?? 0) + share / total; }
}

/**
 * Shares as normalised roots, sparse
 * @param sum - Shares by colour index
 * @returns The colours
 */
function toColors(sum: Float64Array): Colors {
    // Plain loops over the values: it runs for every part of every photo
    let total = 0;
    let count = 0;
    for (const share of sum) {
        total += share;
        if (share > 0) { count++; }
    }
    const indices = new Uint8Array(count);
    const roots = new Float32Array(count);
    let at = 0;
    let index = 0;
    for (const share of sum) {
        if (share > 0) {
            indices[at] = index;
            roots[at] = Math.sqrt(share / total);
            at++;
        }
        index++;
    }
    return { indices, roots };
}

/** Where a map lies in a photo */
interface Placement {
    readonly column: number;
    readonly row: number;
    readonly rotation: number;
    readonly width: number;
    readonly height: number;
}

/**
 * The quarter of a photo a map's quarter lies in; a quarter's centre never lies on the photo's middle line
 * @param placement - Where the map lies
 * @param quarter - The quarter of the map, as it hangs
 * @returns The photo's quarter, 0?3
 */
function quarterOfPhoto(placement: Placement, quarter: number): number {
    const x = placement.column + (quarter % 2 === 0 ? 0.25 : 0.75);
    const y = placement.row + (quarter < 2 ? 0.25 : 0.75);
    return (x > placement.width / 2 ? 1 : 0) + (y > placement.height / 2 ? 2 : 0);
}

/**
 * Add a map's colours to a photo's
 * @param sums - Shares by colour index: blurred, then the photo's quarters
 * @param signature - The map's signature
 * @param placement - Where it lies, and how it is turned
 */
function addMap(sums: readonly Float64Array[], signature: MapSignature, placement: Placement): void {
    const [blurred] = sums;
    if (blurred) { addShares(blurred, signature.blurred); }
    for (const quarter of [0, 1, 2, 3]) {
        const own = signature.quarters[TURNED_QUARTERS[placement.rotation % 4]?.[quarter] ?? quarter] ?? [];
        const sum = sums[1 + quarterOfPhoto(placement, quarter)];
        if (sum && own.length > 0) { addShares(sum, own); }
    }
}

/**
 * A photo's colours from its maps' signatures
 * @param picture - The photo: a picture, or a larger picture
 * @param signatures - Signatures by picture hash
 * @returns Its colours, or undefined when none of its maps has a signature
 */
export function photoColors(picture: GalleryPicture, signatures: ReadonlyMap<string, MapSignature>): PhotoColors | undefined {
    const { width, height, cells } = picture.piece ?? { width: 1, height: 1, cells: [{ hash: picture.hash, rotation: 0 }] };
    const sums = [0, 1, 2, 3, 4].map(() => new Float64Array(MAP_COLOR_COUNT));
    let signed = false;
    for (const [at, cell] of cells.entries()) {
        const signature = cell && signatures.get(cell.hash);
        if (!signature || signature.blurred.length === 0) { continue; }
        signed = true;
        addMap(sums, signature, { column: at % width, row: Math.floor(at / width), rotation: cell.rotation, width, height });
    }
    return signed ? { parts: sums.map(sum => toColors(sum)) } : undefined;
}

/**
 * A photo's roots, dense: `MAP_COLOR_COUNT` per part
 * @param dense - Filled in place
 * @param photo - The photo
 */
function fillDense(dense: Float32Array, photo: PhotoColors): void {
    dense.fill(0);
    for (const [part, { indices, roots }] of photo.parts.entries()) {
        for (const [at, index] of indices.entries()) { dense[part * MAP_COLOR_COUNT + index] = roots[at] ?? 0; }
    }
}

/**
 * A photo's colours in flat arrays, for the hot loop of {@link distances}:
 * each colour's place in a dense row (`part * MAP_COLOR_COUNT + index`) and
 * root, part after part, and where each part ends
 */
interface FlatColors {
    readonly keys: Uint16Array;
    readonly roots: Float32Array;
    readonly ends: Uint16Array;
}

/**
 * A photo's colours, flat
 * @param photo - The photo
 * @returns Its colours, flat
 */
function flatten(photo: PhotoColors): FlatColors {
    const keys = photo.parts.flatMap((part, at) => [...part.indices].map(index => at * MAP_COLOR_COUNT + index));
    const roots = photo.parts.flatMap(part => [...part.roots]);
    const ends = new Uint16Array(photo.parts.length);
    let end = 0;
    for (const [at, part] of photo.parts.entries()) {
        end += part.indices.length;
        ends[at] = end;
    }
    return { keys: Uint16Array.from(keys), roots: Float32Array.from(roots), ends };
}

/**
 * How different two photos look: indexed loops over flat arrays, as it runs
 * for every pair (780,000 for 1,250 photos); the same sums in the same order
 * as over the photos' parts
 * @param dense - The first photo's roots, `MAP_COLOR_COUNT` per part
 * @param photo - The first photo, flat
 * @param other - The second photo, flat
 * @returns The distance, 0 for the same colours
 */
function distance(dense: Float32Array, photo: FlatColors, other: FlatColors): number {
    let total = 0;
    let at = 0;
    for (let part = 0; part < other.ends.length; part++) {
        const start = at;
        const end = other.ends[part] ?? 0;
        let dot = 0;
        for (; at < end; at++) { dot += (dense[other.keys[at] ?? 0] ?? 0) * (other.roots[at] ?? 0); }
        const own = (photo.ends[part] ?? 0) > (photo.ends[part - 1] ?? 0) ? 1 : 0;
        const theirs = end > start ? 1 : 0;
        total += (part === 0 ? 1 : QUARTER_WEIGHT) * Math.sqrt(Math.max(0, own + theirs - 2 * dot));
    }
    return total;
}

/**
 * Every pair's distance
 * @param photos - The photos' colours
 * @returns Distances, row by row
 */
function distances(photos: readonly PhotoColors[]): Float32Array {
    const count = photos.length;
    const matrix = new Float32Array(count * count);
    const dense = new Float32Array((photos[0]?.parts.length ?? 0) * MAP_COLOR_COUNT);
    const flat = photos.map(photo => flatten(photo));
    for (let row = 0; row < count; row++) {
        const photo = photos[row];
        const flatRow = flat[row];
        if (!photo || !flatRow) { continue; }
        fillDense(dense, photo);
        for (let column = row + 1; column < count; column++) {
            const other = flat[column];
            if (!other) { continue; }
            const value = distance(dense, flatRow, other);
            matrix[row * count + column] = value;
            matrix[column * count + row] = value;
        }
    }
    return matrix;
}

/**
 * Finds the photos that look most like one, by colour: the shortlist the
 * snapshot job compares pixel by pixel for near copies (map-art-twins.ts).
 * The photos to choose from are flattened once
 * @param others - The photos to choose from
 * @returns For a photo's colours and a count, their places in `others`, the most alike first
 */
export function nearestPhotos(others: readonly PhotoColors[]): (photo: PhotoColors, count: number) => readonly number[] {
    const flat = others.map(other => flatten(other));
    const dense = new Float32Array((others[0]?.parts.length ?? 0) * MAP_COLOR_COUNT);
    return (photo, count) => {
        fillDense(dense, photo);
        const own = flatten(photo);
        const scored = flat.map((other, place) => ({ place, value: distance(dense, own, other) }));
        return scored.toSorted((a, b) => a.value - b.value || a.place - b.place).slice(0, count).map(({ place }) => place);
    };
}

/** Photos in the Similar order, with what grouping them needs */
export interface SimilarPath<T> {
    /** The photos with colours in path order, then those without (not signed yet) in their own order */
    readonly photos: readonly T[];
    /** How many of them have colours: the first ones */
    readonly signed: number;
    /** Each photo's colours, by place; undefined for the unsigned */
    readonly colors: readonly (PhotoColors | undefined)[];
    /** How different two photos with colours look, by place */
    readonly distance: (a: number, b: number) => number;
}

/**
 * The Similar order: like photos side by side, from the first
 * @param photos - The photos, the one to start from first
 * @param colorsOf - A photo's colours
 * @returns The photos in order, with their colours and distances
 */
export function similarPath<T>(photos: readonly T[], colorsOf: (photo: T) => PhotoColors | undefined): SimilarPath<T> {
    const entries = photos.map(photo => ({ photo, colors: colorsOf(photo) }));
    const signed = entries.flatMap(entry => (entry.colors ? [{ photo: entry.photo, colors: entry.colors }] : []));
    const unsigned = entries.filter(entry => !entry.colors);
    const matrix = distances(signed.map(({ colors }) => colors));
    const path = [...shortPath(matrix, signed.length)];
    const count = signed.length;
    const ordered = [...path.flatMap((position) => {
        const entry = signed[position];
        return entry ? [entry] : [];
    }), ...unsigned];
    return {
        photos: ordered.map(({ photo }) => photo),
        signed: count,
        colors: ordered.map(({ colors }) => colors),
        distance: (a, b) => matrix[(path[a] ?? 0) * count + (path[b] ?? 0)] ?? 0,
    };
}
