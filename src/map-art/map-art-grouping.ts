/**
 * The groups of the Map Art page's Colour order (ADR-049 sections 14 and
 * 15): the path (map-art-similarity.ts) is cut where it jumps far, and the
 * groups trusted players made by hand take their photos out of it; the photos
 * nobody grouped (the unsorted ones) are grouped automatically. Each group has
 * its main colours, for the line that sets it apart. The coloured groups are
 * ordered by a short path (map-art-seriation.ts) through their perceptual
 * CIELAB kernel distances (using each group's top 16 weighted blurred colours,
 * anchored at the lightest extreme of their first eigenvector so the order is
 * stable as new art arrives), with unsigned photos last. Pure; lazy, with the page.
 *
 * @module map-art/map-art-grouping
 */

import { MAP_COLOR_COUNT, mapColor } from '../contracts/map-colors.js';
import { shortPath } from './map-art-seriation.js';
import type { SimilarPath } from './map-art-similarity.js';

/** A step shorter than this share of all steps never starts a group (on the server's pictures: the stockings stay on one line) */
const SHORT_STEPS = 0.6;

/** Fewest photos an automatic group has; shorter runs between groups go together as one mixed group */
const MIN_GROUP = 3;

/** Main colours shown per group on its divider */
const MAIN_COLORS = 4;

/** Weighted blurred colours kept per group when comparing groups by colour */
const GROUP_COLORS = 16;

/** CIELAB distance scale (ΔE) of the RBF kernel used to project colour groups onto their first eigenvector */
const COLOR_KERNEL_SCALE = 35;
const KERNEL_DENOM = 2 * COLOR_KERNEL_SCALE * COLOR_KERNEL_SCALE;

/** Power iteration limits for the first eigenvector */
const MAX_EIGEN_PASSES = 50;
const EIGEN_EPSILON = 1e-7;
const TIE_EPSILON = 1e-9;

/** A group's main colour with its normalised share among the kept colours */
interface WeightedColor {
    readonly index: number;
    readonly weight: number;
}

/** Cached CIELAB coordinates for the map palette, computed on demand */
const labCache = new Map<number, readonly [number, number, number]>();

/**
 * CIELAB curve of a relative tristimulus value
 * @param value - X/Xn, Y/Yn or Z/Zn
 * @returns Curve value
 */
function labCurve(value: number): number {
    return value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116;
}

/**
 * A palette colour in CIELAB (`[L, a, b]`)
 * @param index - Map colour index
 * @returns `[L, a, b]`
 */
function colorLab(index: number): readonly [number, number, number] {
    const cached = labCache.get(index);
    if (cached) { return cached; }
    const [r = 0, g = 0, b = 0] = mapColor(index).slice(0, 3).map((channel) => {
        const linear = channel / 255;
        return linear > 0.04045 ? ((linear + 0.055) / 1.055) ** 2.4 : linear / 12.92;
    });
    const x = labCurve((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = labCurve((0.2126 * r + 0.7152 * g + 0.0722 * b));
    const z = labCurve((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    const lab: readonly [number, number, number] = [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    labCache.set(index, lab);
    return lab;
}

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
 * The most common blurred colours of some photos, with their normalised shares
 * @param path - The order, with each photo's colours
 * @param places - The photos' places in it
 * @returns Colour indices and weights summing to 1, most common first
 */
function mainColors<T>(path: SimilarPath<T>, places: readonly number[]): readonly WeightedColor[] {
    const shares = new Float64Array(MAP_COLOR_COUNT);
    for (const place of places) {
        const blurred = path.colors[place]?.parts[0];
        if (!blurred) { continue; }
        for (const [at, index] of blurred.indices.entries()) { shares[index] = (shares[index] ?? 0) + (blurred.roots[at] ?? 0) ** 2; }
    }
    const kept = [...shares.keys()].filter(index => (shares[index] ?? 0) > 0)
        .toSorted((a, b) => (shares[b] ?? 0) - (shares[a] ?? 0)).slice(0, GROUP_COLORS);
    const total = kept.reduce((sum, index) => sum + (shares[index] ?? 0), 0);
    return total > 0 ? kept.map(index => ({ index, weight: (shares[index] ?? 0) / total })) : [];
}

/**
 * Perceptual colour similarity between two groups' main palettes in CIELAB
 * @param a - First group's weighted main colours
 * @param b - Second group's weighted main colours
 * @returns Kernel inner product in `[0, 1]`
 */
function paletteSimilarity(a: readonly WeightedColor[], b: readonly WeightedColor[]): number {
    let sum = 0;
    for (const colorA of a) {
        const [lA, aA, bA] = colorLab(colorA.index);
        for (const colorB of b) {
            const [lB, aB, bB] = colorLab(colorB.index);
            const distanceSq = (lA - lB) ** 2 + (aA - aB) ** 2 + (bA - bB) ** 2;
            sum += colorA.weight * colorB.weight * Math.exp(-distanceSq / KERNEL_DENOM);
        }
    }
    return sum;
}

/**
 * Pairwise perceptual palette similarity matrix for coloured groups
 * @param palettes - Each coloured group's weighted main colours
 * @returns `count × count` similarity matrix, row by row
 */
function similarityMatrix(palettes: readonly (readonly WeightedColor[])[]): Float64Array {
    const count = palettes.length;
    const matrix = new Float64Array(count * count);
    for (let row = 0; row < count; row++) {
        for (let col = row; col < count; col++) {
            const value = paletteSimilarity(palettes[row] ?? [], palettes[col] ?? []);
            matrix[row * count + col] = value;
            matrix[col * count + row] = value;
        }
    }
    return matrix;
}

/**
 * Double-center a similarity matrix in place to form its Kernel PCA Gram matrix
 * @param similarity - `count × count` similarity matrix, row by row
 * @param count - Number of groups
 * @returns `count × count` centered Gram matrix, row by row
 */
function centeredGram(similarity: Float64Array, count: number): Float64Array {
    const gram = Float64Array.from(similarity);
    const rowMean = new Float64Array(count);
    let total = 0;
    for (let row = 0; row < count; row++) {
        let sum = 0;
        for (let col = 0; col < count; col++) { sum += gram[row * count + col] ?? 0; }
        rowMean[row] = sum / count;
        total += sum;
    }
    const grandMean = total / (count * count);
    for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
            gram[row * count + col] = (gram[row * count + col] ?? 0) - (rowMean[row] ?? 0) - (rowMean[col] ?? 0) + grandMean;
        }
    }
    return gram;
}

/**
 * Hilbert-space distance matrix from a kernel similarity matrix: `sqrt(K_ii + K_jj - 2 K_ij)`
 * @param similarity - `count × count` similarity matrix, row by row
 * @param count - Number of groups
 * @returns `count × count` distance matrix, row by row
 */
function kernelDistances(similarity: Float64Array, count: number): Float32Array {
    const matrix = new Float32Array(count * count);
    for (let row = 0; row < count; row++) {
        const selfRow = similarity[row * count + row] ?? 0;
        for (let col = row + 1; col < count; col++) {
            const selfCol = similarity[col * count + col] ?? 0;
            const value = Math.sqrt(Math.max(0, selfRow + selfCol - 2 * (similarity[row * count + col] ?? 0)));
            matrix[row * count + col] = value;
            matrix[col * count + row] = value;
        }
    }
    return matrix;
}

/**
 * Weighted mean CIELAB colour of a group's palette
 * @param palette - Weighted main colours
 * @returns `[L, a, b]`
 */
function meanLab(palette: readonly WeightedColor[]): readonly [number, number, number] {
    let [l, a, b] = [0, 0, 0];
    for (const { index, weight } of palette) {
        const [cL, cA, cB] = colorLab(index);
        l += cL * weight;
        a += cA * weight;
        b += cB * weight;
    }
    return [l, a, b];
}

/**
 * Flip the sign of every entry in a vector in place
 * @param vector - Vector to negate
 */
function negateVector(vector: Float64Array): void {
    for (let at = 0; at < vector.length; at++) { vector[at] = -(vector[at] ?? 0); }
}

/**
 * Orient the first eigenvector deterministically so lighter groups sit at the positive end
 * @param vector - Unit eigenvector (mutated in place)
 * @param labs - Each group's mean CIELAB
 */
function orientEigenvector(vector: Float64Array, labs: readonly (readonly [number, number, number])[]): void {
    for (const channel of [0, 1, 2] as const) {
        const mean = labs.reduce((sum, lab) => sum + lab[channel], 0) / labs.length;
        const dot = labs.reduce((sum, lab, at) => sum + (vector[at] ?? 0) * (lab[channel] - mean), 0);
        if (Math.abs(dot) > TIE_EPSILON) {
            if (dot < 0) { negateVector(vector); }
            return;
        }
    }
    const first = vector.find(value => Math.abs(value) > TIE_EPSILON) ?? 0;
    if (first < 0) { negateVector(vector); }
}

/**
 * Project each coloured group onto the first eigenvector of its centered
 * perceptual similarity matrix (Kernel PCA)
 * @param palettes - Weighted colours of each coloured group
 * @param similarity - `count × count` kernel similarity matrix
 * @returns One projection score per group (all 0 when all palettes are identical)
 */
function firstEigenvectorScores(palettes: readonly (readonly WeightedColor[])[], similarity: Float64Array): Float64Array {
    const count = palettes.length;
    if (count < 2) { return new Float64Array(count); }
    const gram = centeredGram(similarity, count);
    const labs = palettes.map(palette => meanLab(palette));
    const meanOf = (channel: 0 | 1 | 2): number => labs.reduce((sum, lab) => sum + lab[channel], 0) / count;
    const [meanL, meanA, meanB] = [meanOf(0), meanOf(1), meanOf(2)];
    let vector = Float64Array.from(labs, (lab, at) => (lab[0] - meanL) + 0.01 * (lab[1] - meanA) + 0.001 * (lab[2] - meanB) + 1e-5 * (at - (count - 1) / 2));
    for (let pass = 0; pass < MAX_EIGEN_PASSES; pass++) {
        const next = new Float64Array(count);
        for (let row = 0; row < count; row++) {
            let sum = 0;
            for (let col = 0; col < count; col++) { sum += (gram[row * count + col] ?? 0) * (vector[col] ?? 0); }
            next[row] = sum;
        }
        const norm = Math.hypot(...next);
        if (norm < TIE_EPSILON) { return new Float64Array(count); }
        let delta = 0;
        for (let at = 0; at < count; at++) {
            const scaled = (next[at] ?? 0) / norm;
            delta = Math.max(delta, Math.abs(scaled - (vector[at] ?? 0)));
            next[at] = scaled;
        }
        vector = next;
        if (delta < EIGEN_EPSILON) { break; }
    }
    orientEigenvector(vector, labs);
    return vector;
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
 * Order coloured groups along a short perceptual path in CIELAB kernel space,
 * anchored at the lightest extreme of their first eigenvector so the order is
 * deterministic and similar groups stay adjacent without collapsing orthogonal hues
 * @param entries - Coloured groups with their weighted palettes
 * @returns The entries in visiting order
 */
function orderColouredGroups<T extends { readonly palette: readonly WeightedColor[] }>(entries: readonly T[]): readonly T[] {
    if (entries.length < 2) { return entries; }
    const palettes = entries.map(entry => entry.palette);
    const similarity = similarityMatrix(palettes);
    const scores = firstEigenvectorScores(palettes, similarity);
    // Start at the lightest extreme of the first eigenvector; tie-break by path order
    const anchored = entries.map((entry, at) => ({ entry, at, score: scores[at] ?? 0 }))
        .toSorted((a, b) => (Math.abs(b.score - a.score) > TIE_EPSILON ? b.score - a.score : a.at - b.at))
        .map(({ entry }) => entry);
    const anchoredSimilarity = similarityMatrix(anchored.map(entry => entry.palette));
    const path = [...shortPath(kernelDistances(anchoredSimilarity, anchored.length), anchored.length)];
    return path.flatMap((index) => {
        const entry = anchored[index];
        return entry ? [entry] : [];
    });
}

/**
 * The photos of the Colour order in groups: those grouped by hand together,
 * the others (unsorted) grouped automatically, and the coloured groups ordered
 * along a short path in perceptual CIELAB kernel space (unsigned last)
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
    const raw = [
        ...automaticGroups(path, free).map(places => ({ places })),
        ...[...byHand].map(([id, places]) => ({ places, id })),
    ].toSorted((a, b) => (a.places[0] ?? 0) - (b.places[0] ?? 0))
        .map(entry => ({ ...entry, palette: mainColors(path, entry.places) }));
    const coloured = raw.filter(entry => entry.palette.length > 0);
    const unsigned = raw.filter(entry => entry.palette.length === 0);
    const ordered = [...orderColouredGroups(coloured), ...unsigned];
    return ordered.map(({ places, palette, ...hand }) => ({
        ...hand,
        photos: places.flatMap((place) => {
            const photo = path.photos[place];
            return photo === undefined ? [] : [photo];
        }),
        colors: palette.slice(0, MAIN_COLORS).map(({ index }) => index),
    }));
}
