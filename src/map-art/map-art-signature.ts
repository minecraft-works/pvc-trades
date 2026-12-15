/**
 * A map art picture's colour signature, for the Map Art page's Similar order
 * (ADR-049 section 14): the colours a player sees, by palette colour, and the
 * colours of each quarter. Chosen by a benchmark on the server's pictures:
 * colour distributions find similar map art far better than layout or edge
 * features, and blurring first makes dithering count as the colour it
 * shows. Pure; the hourly snapshot job computes it (scripts/history/map-signatures.ts)
 * and the page reads it (map-art-similarity.ts).
 *
 * @module map-art/map-art-signature
 */

import { MAP_COLOR_COUNT, MAP_SIZE, mapColor } from '../contracts/map-colors.js';

/** Indices below this are transparent (base colour 0) */
const FIRST_VISIBLE = 4;

/** Pixels on a side of a block averaged into one colour: dithering mixes within it */
const BLOCK = 4;

/** Most palette colours kept of the blurred picture, and of each quarter */
const BLURRED_COLORS = 32;
const QUARTER_COLORS = 8;

/** What a kept colour's share is written as: 255 is the whole */
const SHARE_SCALE = 255;

/** A colour and its share, `SHARE_SCALE` being the whole */
export interface SignatureColor {
    readonly index: number;
    readonly share: number;
}

/** A picture's signature: its blurred colours, and the colours of its quarters (top left, top right, bottom left, bottom right) */
export interface MapSignature {
    readonly blurred: readonly SignatureColor[];
    readonly quarters: readonly (readonly SignatureColor[])[];
}

/**
 * The CIELAB curve of a relative tristimulus value
 * @param t - X/Xn, Y/Yn or Z/Zn
 * @returns Its curve value
 */
function labCurve(t: number): number {
    return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

/**
 * A colour in CIELAB, where distances match what the eye sees
 * @param rgb - Red, green and blue, 0–255
 * @returns `[L, a, b]`
 */
function toLab(rgb: readonly number[]): readonly [number, number, number] {
    const [r = 0, g = 0, b = 0] = rgb.map((channel) => {
        const c = channel / 255;
        return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
    });
    const x = labCurve((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = labCurve(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = labCurve((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Every palette colour in CIELAB, three numbers each */
let paletteLab: Float64Array | undefined;

function labOfPalette(): Float64Array {
    if (!paletteLab) {
        paletteLab = new Float64Array(MAP_COLOR_COUNT * 3);
        for (let index = FIRST_VISIBLE; index < MAP_COLOR_COUNT; index++) {
            paletteLab.set(toLab(mapColor(index)), index * 3);
        }
    }
    return paletteLab;
}

/**
 * The palette colour nearest to a colour
 * @param lab - The palette in CIELAB
 * @param colour - `[L, a, b]`
 * @returns Its index
 */
function nearestColor(lab: Float64Array, colour: readonly [number, number, number]): number {
    let best = FIRST_VISIBLE;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let index = FIRST_VISIBLE; index < MAP_COLOR_COUNT; index++) {
        const deltaL = (lab[index * 3] ?? 0) - colour[0];
        const deltaA = (lab[index * 3 + 1] ?? 0) - colour[1];
        const deltaB = (lab[index * 3 + 2] ?? 0) - colour[2];
        const distance = deltaL * deltaL + deltaA * deltaA + deltaB * deltaB;
        if (distance < bestDistance) {
            bestDistance = distance;
            best = index;
        }
    }
    return best;
}

/**
 * The most common colours of a count, with their shares of what is kept
 * @param counts - Pixels or blocks per colour index
 * @param keep - Most colours kept
 * @returns Colours, most common first
 */
function topColors(counts: Uint32Array, keep: number): readonly SignatureColor[] {
    const kept = [...counts.entries()]
        .filter(([, count]) => count > 0)
        .toSorted(([indexA, countA], [indexB, countB]) => countB - countA || indexA - indexB)
        .slice(0, keep);
    const total = kept.reduce((sum, [, count]) => sum + count, 0);
    return kept.map(([index, count]) => ({ index, share: Math.max(1, Math.round(count / total * SHARE_SCALE)) }));
}

/**
 * The average colour of a block's visible pixels
 * @param indices - The 16,384 colour indices
 * @param lab - The palette in CIELAB
 * @param corner - The block's top left pixel
 * @param corner.top - Its row
 * @param corner.left - Its column
 * @returns `[L, a, b]`, or undefined when the block is transparent
 */
function blockMean(indices: Uint8Array, lab: Float64Array, corner: { readonly top: number; readonly left: number }): readonly [number, number, number] | undefined {
    const sum = [0, 0, 0];
    let visible = 0;
    for (let pixel = 0; pixel < BLOCK * BLOCK; pixel++) {
        const index = indices[(corner.top + Math.floor(pixel / BLOCK)) * MAP_SIZE + corner.left + pixel % BLOCK] ?? 0;
        if (index < FIRST_VISIBLE || index >= MAP_COLOR_COUNT) { continue; }
        for (const channel of [0, 1, 2]) { sum[channel] = (sum[channel] ?? 0) + (lab[index * 3 + channel] ?? 0); }
        visible++;
    }
    const [l = 0, a = 0, b = 0] = sum;
    return visible === 0 ? undefined : [l / visible, a / visible, b / visible];
}

/**
 * The colours of the blurred picture: each 4 ? 4 block's average colour (its
 * visible pixels), as the nearest palette colour
 * @param indices - The 16,384 colour indices
 * @returns Blocks per colour index
 */
function blurredCounts(indices: Uint8Array): Uint32Array {
    const lab = labOfPalette();
    const counts = new Uint32Array(MAP_COLOR_COUNT);
    const nearest = new Map<string, number>();
    for (let block = 0; block < (MAP_SIZE / BLOCK) ** 2; block++) {
        const mean = blockMean(indices, lab, { top: Math.floor(block / (MAP_SIZE / BLOCK)) * BLOCK, left: block % (MAP_SIZE / BLOCK) * BLOCK });
        if (!mean) { continue; }
        // Flat art repeats its blocks: look each average up once
        const key = mean.map(value => value.toFixed(1)).join(',');
        const index = nearest.get(key) ?? nearestColor(lab, mean);
        nearest.set(key, index);
        counts[index] = (counts[index] ?? 0) + 1;
    }
    return counts;
}

/**
 * A picture's colour signature
 * @param indices - The 16,384 colour indices
 * @returns Its signature; no colours for a transparent picture
 */
export function computeMapSignature(indices: Uint8Array): MapSignature {
    const half = MAP_SIZE / 2;
    const quarters = [0, 1, 2, 3].map(() => new Uint32Array(MAP_COLOR_COUNT));
    for (const [pixel, index] of indices.entries()) {
        if (index < FIRST_VISIBLE || index >= MAP_COLOR_COUNT) { continue; }
        const quarter = (pixel % MAP_SIZE >= half ? 1 : 0) + (Math.floor(pixel / MAP_SIZE) >= half ? 2 : 0);
        const counts = quarters[quarter];
        if (counts) { counts[index] = (counts[index] ?? 0) + 1; }
    }
    return { blurred: topColors(blurredCounts(indices), BLURRED_COLORS), quarters: quarters.map(counts => topColors(counts, QUARTER_COLORS)) };
}

/**
 * A signature as text: base64 of, for the blurred colours and then each
 * quarter, a count and that many (colour index, share) byte pairs
 * @param signature - The signature
 * @returns Base64
 */
export function encodeMapSignature(signature: MapSignature): string {
    const bytes = [signature.blurred, ...signature.quarters].flatMap(colors => [colors.length, ...colors.flatMap(({ index, share }) => [index, share])]);
    return btoa(String.fromCodePoint(...bytes));
}

/**
 * Read a signature
 * @param text - Base64, as {@link encodeMapSignature} writes it
 * @returns The signature, or undefined for text that isn't one
 */
export function decodeMapSignature(text: string): MapSignature | undefined {
    let bytes: Uint8Array;
    try {
        bytes = Uint8Array.from(atob(text), char => char.codePointAt(0) ?? 0);
    } catch {
        return undefined;
    }
    const parts: SignatureColor[][] = [];
    let offset = 0;
    while (parts.length < 5) {
        const count = bytes[offset] ?? -1;
        if (count < 0 || offset + 1 + count * 2 > bytes.length) { return undefined; }
        const colors = Array.from({ length: count }, (_unused, at) => ({ index: bytes[offset + 1 + at * 2] ?? 0, share: bytes[offset + 2 + at * 2] ?? 0 }));
        if (colors.some(({ index }) => index < FIRST_VISIBLE || index >= MAP_COLOR_COUNT)) { return undefined; }
        parts.push(colors);
        offset += 1 + count * 2;
    }
    const [blurred = [], ...quarters] = parts;
    return offset === bytes.length ? { blurred, quarters } : undefined;
}
