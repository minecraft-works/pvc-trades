/**
 * The item texture index (ADR-057), `public/item-textures.json`, written by
 * `scripts/generate-item-textures.ts`: where each texture lies in the game's
 * jar on Mojang's server, and how each item type is drawn (flat layers, or a
 * block as a small cube). It holds numbers and names only, no texture. Pure:
 * it says which textures an item needs; collectables/texture-loader.ts
 * fetches them.
 *
 * @module collectables/texture-index
 */

import * as v from 'valibot';

/** A texture in the jar: its path under `textures/` without `.png`, where its local header starts, its compressed size and method */
const JarTextureSchema = v.strictTuple([v.string(), v.number(), v.number(), v.number()]);

const TextureReferencesSchema = v.array(v.pipe(v.number(), v.safeInteger(), v.minValue(0)));

/** An item drawn flat (`l`: layers, bottom first) or as a cube (`c`: top, left and right faces) */
const ItemModelSchema = v.union([
    v.object({ l: v.pipe(TextureReferencesSchema, v.minLength(1)) }),
    v.object({ c: v.pipe(TextureReferencesSchema, v.length(3)) }),
]);

const TextureIndexSchema = v.object({
    v: v.literal(1),
    /** The Minecraft version the textures are of */
    version: v.string(),
    jar: v.pipe(v.string(), v.url()),
    /** A copy of the same textures, file by file (`<mirror><path>.png`), for when the jar can't be read */
    mirror: v.pipe(v.string(), v.url()),
    textures: v.array(JarTextureSchema),
    glint: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(0))),
    items: v.record(v.string(), ItemModelSchema),
});

export type TextureIndex = Readonly<v.InferOutput<typeof TextureIndexSchema>>;

/** Where to get one texture of the game's jar, and its copy file by file */
export interface TextureSource {
    readonly path: string;
    readonly offset: number;
    readonly size: number;
    readonly method: number;
    readonly mirror: string;
}

/** How to draw an item: flat layers, bottom first, or a block's three visible faces */
export type ItemIcon =
    | { readonly kind: 'flat'; readonly layers: readonly TextureSource[] }
    | { readonly kind: 'cube'; readonly faces: readonly [TextureSource, TextureSource, TextureSource] };

/**
 * Read the index
 * @param data - The parsed JSON
 * @returns The index, or undefined when it isn't one
 */
export function parseTextureIndex(data: unknown): TextureIndex | undefined {
    const parsed = v.safeParse(TextureIndexSchema, data);
    return parsed.success ? parsed.output : undefined;
}

/**
 * A texture of the jar
 * @param index - The index
 * @param reference - Its number in the index
 * @returns Where to get it, or undefined for a number the index doesn't have
 */
function jarTexture(index: TextureIndex, reference: number): TextureSource | undefined {
    const texture = index.textures[reference];
    if (!texture) { return undefined; }
    const [path, offset, size, method] = texture;
    return { path, offset, size, method, mirror: `${index.mirror}${path}.png` };
}

/**
 * How the game draws an item type in the inventory
 * @param index - The index
 * @param type - The item's type, as the shop data has it (`BROWN_DYE`)
 * @returns Its icon, or undefined for an item the index can't draw (a chest, a head)
 *
 * @example
 * itemIcon(index, 'BROWN_DYE') // the brown dye, flat
 * itemIcon(index, 'COAL_ORE')  // the coal ore cube
 */
export function itemIcon(index: TextureIndex, type: string): ItemIcon | undefined {
    const model = index.items[type.toLowerCase()];
    if (!model) { return undefined; }
    if ('l' in model) {
        const layers = model.l.map(reference => jarTexture(index, reference));
        return layers.every(layer => layer !== undefined) ? { layers, kind: 'flat' } : undefined;
    }
    const [top, left, right] = model.c.map(reference => jarTexture(index, reference));
    return top && left && right ? { kind: 'cube', faces: [top, left, right] } : undefined;
}

/**
 * The game's enchantment glint
 * @param index - The index
 * @returns Where to get it, or undefined when the index lacks it
 */
export function glintTexture(index: TextureIndex): TextureSource | undefined {
    return index.glint === undefined ? undefined : jarTexture(index, index.glint);
}
