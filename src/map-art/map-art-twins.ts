/**
 * Near copies of map art (ADR-049 section 17): two maps that show the same
 * picture but for a few pixels (a map made again, a marker that moved, a
 * signature added). Pixel by pixel, not by colour counts: a histogram keeps
 * no shapes; a pixel only shaded otherwise counts a quarter: a map of an area
 * made again shades its blocks again (a map colour index is a base colour ×
 * 4 plus a shade). Maps never shift, they hang on the game's 128-pixel grid. The
 * hourly snapshot job compares each new map with the maps that look most
 * like it by colour (`nearestPhotos()`, the shortlist that finds every near
 * copy on the server's pictures) and stores the pairs; the page stacks the
 * photos they make (map-art-stacks.ts). Pure.
 *
 * @module map-art/map-art-twins
 */

import { MAP_PICTURE_BYTES } from '../contracts/map-colors.js';

/** Indices below this are transparent: all alike */
const FIRST_VISIBLE = 4;

/** Shades per base colour: index = base colour × 4 + shade */
const SHADES = 4;

/** How the job finds near copies */
export const TWINS = {
    /** Maps compared pixel by pixel with each new one: the most alike by colour (on the server's pictures every near copy was among the 40) */
    SHORTLIST: 40,
    /** Most pixels two maps differ in to be kept as a pair: 5 %, so a larger picture with one map a bit more changed still adds up */
    MAX_PIXELS: Math.floor(MAP_PICTURE_BYTES * 0.05),
} as const;

/** A map's colour indices, by its hash */
export interface MapPixels {
    readonly hash: string;
    readonly indices: Uint8Array;
}

/** Two near copies, the lower hash first, and how many pixels they differ in */
export type TwinPair = readonly [string, string, number];

/** Near copies: for each map, the maps it nearly copies and how many pixels they differ in */
export type Twins = ReadonlyMap<string, ReadonlyMap<string, number>>;

/**
 * Near copies from the pairs the job found, for the page (map-art-stacks.ts)
 * @param pairs - Two maps and how many pixels they differ in
 * @returns Each map's near copies
 */
export function readTwins(pairs: readonly TwinPair[]): Twins {
    const twins = new Map<string, Map<string, number>>();
    const add = (map: string, other: string, pixels: number): void => {
        const known = twins.get(map) ?? new Map<string, number>();
        known.set(other, pixels);
        twins.set(map, known);
    };
    for (const [a, b, pixels] of pairs) {
        add(a, b, pixels);
        add(b, a, pixels);
    }
    return twins;
}

/**
 * How many pixels two maps differ in: a pixel of another base colour counts
 * one, a pixel only shaded otherwise a quarter (a map made again shades its
 * blocks again; a picture drawn in shades of one colour still differs from
 * another), transparent pixels are all alike
 * @param a - A map's 16,384 colour indices
 * @param b - Another's
 * @returns The count, 0 to 16,384
 */
export function pixelDifference(a: Uint8Array, b: Uint8Array): number {
    let [colours, shades] = [0, 0];
    for (let pixel = 0; pixel < MAP_PICTURE_BYTES; pixel++) {
        const [first = 0, second = 0] = [a[pixel], b[pixel]];
        if (Math.floor(first / SHADES) !== Math.floor(second / SHADES)) {
            colours++;
        } else if (differs(first, second)) {
            shades++;
        }
    }
    return colours + Math.floor(shades / SHADES);
}

/**
 * Whether two pixels look different (any shade; transparent ones are all alike)
 * @param first - A colour index
 * @param second - Another
 * @returns True when a player sees a difference
 */
function differs(first: number, second: number): boolean {
    return first !== second && (first >= FIRST_VISIBLE || second >= FIRST_VISIBLE);
}

/**
 * Where a map differs from any of some others: what the viewer marks
 * @param map - The map's colour indices
 * @param others - The others'
 * @returns 1 at each pixel that differs, else 0
 */
export function differenceMask(map: Uint8Array, others: readonly Uint8Array[]): Uint8Array {
    return Uint8Array.from({ length: MAP_PICTURE_BYTES }, (_unused, pixel) => (others.some(other => differs(map[pixel] ?? 0, other[pixel] ?? 0)) ? 1 : 0));
}

/**
 * The near copies of a map among others
 * @param map - The map
 * @param others - The maps to compare it with (its shortlist)
 * @returns The pairs within {@link TWINS}.MAX_PIXELS, each once, the lower hash first
 */
export function twinPairs(map: MapPixels, others: readonly MapPixels[]): readonly TwinPair[] {
    const seen = new Set<string>();
    return others.flatMap((other) => {
        if (other.hash === map.hash || seen.has(other.hash)) { return []; }
        seen.add(other.hash);
        const pixels = pixelDifference(map.indices, other.indices);
        if (pixels > TWINS.MAX_PIXELS) { return []; }
        return [map.hash < other.hash ? [map.hash, other.hash, pixels] as const : [other.hash, map.hash, pixels] as const];
    });
}
