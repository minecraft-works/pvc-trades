/**
 * The Map Art page's Similar order (ADR-049 section 14): each photo followed
 * by the one most like it, by colour. A photo's colours come from its maps'
 * signatures (map-art-signature.ts): a larger picture adds up its maps, each
 * quarter of a map counted in the quarter of the picture it lies in, as
 * turned on the wall. Two photos differ by the Hellinger distance of their
 * blurred colours plus a quarter of that of their quarters' colours; the
 * order is a short path through them from the first photo (map-art-seriation.ts),
 * cut into groups where it jumps far (between groups, not within).
 * Pure; lazy, with the page.
 *
 * @module map-art/map-art-similarity
 */

import type { GalleryPicture } from './map-art-index.js';
import { shortPath } from './map-art-seriation.js';
import type { MapSignature, SignatureColor } from './map-art-signature.js';
import { MAP_COLOR_COUNT } from './map-colors.js';

/** How much the quarters' colours count against the blurred colours (the benchmark's best) */
const QUARTER_WEIGHT = 0.25;

/** Colours as square roots of their shares, so a dot product is the Bhattacharyya coefficient */
interface Colors {
    readonly indices: Uint8Array;
    readonly roots: Float32Array;
}

/** A photo's colours: blurred, and per quarter (top left, top right, bottom left, bottom right) */
export interface PhotoColors {
    readonly parts: readonly Colors[];
}

/** A step shorter than this share of all steps never starts a group (on the server's pictures: the stockings stay on one line) */
const SHORT_STEPS = 0.6;

/** Fewest photos a group has; shorter runs between groups go together as one mixed group */
const MIN_GROUP = 3;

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
    const total = sum.reduce((all, share) => all + share, 0);
    const indices = [...sum.keys()].filter(index => (sum[index] ?? 0) > 0);
    return { indices: Uint8Array.from(indices), roots: Float32Array.from(indices, index => Math.sqrt((sum[index] ?? 0) / total)) };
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
 * How different two photos look
 * @param dense - The first photo's roots, `MAP_COLOR_COUNT` per part
 * @param photo - The first photo
 * @param other - The second photo
 * @returns The distance, 0 for the same colours
 */
function distance(dense: Float32Array, photo: PhotoColors, other: PhotoColors): number {
    let total = 0;
    for (const [part, { indices, roots }] of other.parts.entries()) {
        const offset = part * MAP_COLOR_COUNT;
        let dot = 0;
        for (const [at, index] of indices.entries()) { dot += (dense[offset + index] ?? 0) * (roots[at] ?? 0); }
        const own = (photo.parts[part]?.indices.length ?? 0) > 0 ? 1 : 0;
        const theirs = indices.length > 0 ? 1 : 0;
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
    for (const [row, photo] of photos.entries()) {
        fillDense(dense, photo);
        for (const [column, other] of photos.entries()) {
            if (column <= row) { continue; }
            const value = distance(dense, photo, other);
            matrix[row * count + column] = value;
            matrix[column * count + row] = value;
        }
    }
    return matrix;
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
 * Cut a path into groups where it jumps further than {@link cutLength}: a run
 * of fewer than {@link MIN_GROUP} goes with the runs like it around it, as one
 * mixed group, so no line holds a single photo
 * @param path - Positions in visiting order
 * @param matrix - Distances
 * @returns Where each group starts on the path
 */
function groupStarts(path: Int32Array, matrix: Float32Array): readonly number[] {
    const count = path.length;
    const steps = Array.from({ length: Math.max(0, count - 1) }, (_unused, at) => matrix[(path[at] ?? 0) * count + (path[at + 1] ?? 0)] ?? 0);
    const length = cutLength(steps);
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
 * Photos in the Similar order, in groups: like ones side by side, from the
 * first; photos without colours (not signed yet) follow as a group of their own
 * @param photos - The photos, the one to start from first
 * @param colorsOf - A photo's colours
 * @returns The photos, reordered, in groups
 */
export function similarGroups<T>(photos: readonly T[], colorsOf: (photo: T) => PhotoColors | undefined): readonly (readonly T[])[] {
    const signed = photos.flatMap((photo) => {
        const colors = colorsOf(photo);
        return colors ? [{ photo, colors }] : [];
    });
    const withColors = new Set(signed.map(({ photo }) => photo));
    const unsigned = photos.filter(photo => !withColors.has(photo));
    const matrix = distances(signed.map(({ colors }) => colors));
    const path = shortPath(matrix, signed.length);
    const ordered = [...path].flatMap((position) => {
        const entry = signed[position];
        return entry ? [entry.photo] : [];
    });
    const starts = groupStarts(path, matrix);
    const groups = starts.map((start, at) => ordered.slice(start, starts[at + 1] ?? ordered.length));
    return [...groups, unsigned].filter(group => group.length > 0);
}
