/**
 * Map art pictures (ADR-049, docs/map-art.md): 128 × 128 map colour indices
 * as the game holds them, each `base colour × 4 + shade`. The game's palette
 * (`MapColor` of Minecraft 1.21), checks that bytes are a picture, and the
 * raw deflate the pictures travel in. A contract (ADR-051): shared by the
 * sync Worker (which checks what the game mod sends), the snapshot job and
 * the page (which draws them), and only lazy code imports it (ADR-021).
 *
 * @module contracts/map-colors
 */

/** Pixels on a side */
export const MAP_SIZE = 128;

/** Bytes of a picture: one colour index per pixel, row by row from the top left */
export const MAP_PICTURE_BYTES = MAP_SIZE * MAP_SIZE;

/**
 * The game's base colours (`MapColor`, Minecraft 1.21), by id: 0 is
 * transparent. A Minecraft version that adds one adds it here (the mod's
 * minecraft-update skill says so); until then its indices draw transparent.
 */
const BASE_COLORS: readonly number[] = [
    0x00_00_00, 0x7F_B2_38, 0xF7_E9_A3, 0xC7_C7_C7, 0xFF_00_00, 0xA0_A0_FF, 0xA7_A7_A7, 0x00_7C_00,
    0xFF_FF_FF, 0xA4_A8_B8, 0x97_6D_4D, 0x70_70_70, 0x40_40_FF, 0x8F_77_48, 0xFF_FC_F5, 0xD8_7F_33,
    0xB2_4C_D8, 0x66_99_D8, 0xE5_E5_33, 0x7F_CC_19, 0xF2_7F_A5, 0x4C_4C_4C, 0x99_99_99, 0x4C_7F_99,
    0x7F_3F_B2, 0x33_4C_B2, 0x66_4C_33, 0x66_7F_33, 0x99_33_33, 0x19_19_19, 0xFA_EE_4D, 0x5C_DB_D5,
    0x4A_80_FF, 0x00_D9_3A, 0x81_56_31, 0x70_02_00, 0xD1_B1_A1, 0x9F_52_24, 0x95_57_6C, 0x70_6C_8A,
    0xBA_85_24, 0x67_75_35, 0xA0_4D_4E, 0x39_29_23, 0x87_6B_62, 0x57_5C_5C, 0x7A_49_58, 0x4C_3E_5C,
    0x4C_32_23, 0x4C_52_2A, 0x8E_3C_2E, 0x25_16_10, 0xBD_30_31, 0x94_3F_61, 0x5C_19_1D, 0x16_7E_86,
    0x3A_8E_8C, 0x56_2C_3E, 0x14_B4_85, 0x64_64_64, 0xD8_AF_93, 0x7F_A7_96,
];

/** What each shade multiplies a channel by (then ÷ 255): shade 0–3 of a base colour */
const SHADES = [180, 220, 255, 135] as const;

/** Colour indices the game knows: four shades of every base colour */
export const MAP_COLOR_COUNT = BASE_COLORS.length * SHADES.length;

/** Indices below this are base colour 0, transparent */
const TRANSPARENT_BELOW = SHADES.length;

/**
 * Whether bytes are a map picture worth showing: 16,384 indices the game
 * knows, not all transparent
 * @param indices - Colour indices
 * @returns True for a picture
 *
 * @example
 * isMapPicture(new Uint8Array(16_384)) // false: all transparent
 */
export function isMapPicture(indices: Uint8Array): boolean {
    if (indices.length !== MAP_PICTURE_BYTES) { return false; }
    let visible = false;
    for (const index of indices) {
        if (index >= MAP_COLOR_COUNT) { return false; }
        if (index >= TRANSPARENT_BELOW) { visible = true; }
    }
    return visible;
}

/**
 * The colour of an index, as the game draws it
 * @param index - Colour index
 * @returns `[r, g, b, a]`; transparent for base colour 0 and indices the palette lacks
 *
 * @example
 * mapColor(4 * 12 + 2) // [64, 64, 255, 255]: water, its brightest shade
 */
export function mapColor(index: number): readonly [number, number, number, number] {
    const base = BASE_COLORS[Math.floor(index / SHADES.length)];
    const shade = SHADES[index % SHADES.length];
    if (index < TRANSPARENT_BELOW || base === undefined || shade === undefined) { return [0, 0, 0, 0]; }
    const scale = (channel: number): number => Math.floor(channel * shade / 255);
    return [scale(base >> 16 & 0xFF), scale(base >> 8 & 0xFF), scale(base & 0xFF), 255];
}

/** Precomputed RGBA bytes for every 8-bit colour index (256 × 4), so painting a picture allocates no per-pixel tuples */
const PALETTE_RGBA = (() => {
    const table = new Uint8Array(256 * 4);
    for (let index = 0; index < 256; index++) {
        const [red, green, blue, alpha] = mapColor(index);
        const offset = index * 4;
        table[offset] = red;
        table[offset + 1] = green;
        table[offset + 2] = blue;
        table[offset + 3] = alpha;
    }
    return table;
})();

/**
 * A picture's pixels for a canvas (`ImageData`)
 * @param indices - The 16,384 colour indices
 * @returns RGBA bytes, row by row
 */
export function mapPictureRgba(indices: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
    const rgba = new Uint8ClampedArray(indices.length * 4);
    let target = 0;
    for (const index of indices) {
        const source = index * 4;
        rgba[target] = PALETTE_RGBA[source] ?? 0;
        rgba[target + 1] = PALETTE_RGBA[source + 1] ?? 0;
        rgba[target + 2] = PALETTE_RGBA[source + 2] ?? 0;
        rgba[target + 3] = PALETTE_RGBA[source + 3] ?? 0;
        target += 4;
    }
    return rgba;
}

/**
 * Inflate a picture from raw deflate, reading no more than a picture can be
 * @param deflated - Raw deflate (RFC 1951) of the indices
 * @returns The indices, or undefined when they are not valid deflate or longer than a picture
 */
export async function inflateMapPicture(deflated: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | undefined> {
    const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
        start(controller) {
            controller.enqueue(deflated);
            controller.close();
        },
    });
    const reader = input.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) { break; }
            size += value.byteLength;
            if (size > MAP_PICTURE_BYTES) {
                await reader.cancel();
                return undefined;
            }
            chunks.push(value);
        }
    } catch {
        return undefined;
    }
    const indices = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        indices.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return indices;
}

/**
 * A picture's identity: copies of a map, whoever sends them, hash alike
 * @param indices - The 16,384 colour indices
 * @returns SHA-256 in lowercase hex
 */
export async function mapPictureHash(indices: Uint8Array<ArrayBuffer>): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', indices));
    return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
