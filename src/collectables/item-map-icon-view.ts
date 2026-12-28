/**
 * Draws any Minecraft item as the game draws it in the inventory (ADR-057),
 * loading `item-textures.json` and the item's textures on demand. Shared by
 * the Collectables view and the Map view (both the Collectables layer and
 * clicked trade rows).
 *
 * @module collectables/item-map-icon-view
 */

import { html } from 'lit-html';

import { isPotionType, type PotionEffect } from '../contracts/server-items.js';
import { LoadCache } from '../load-cache.js';
import { renderTemplate } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import type { Item } from '../types.js';
import { loadRestore } from './collectable-sources-loader.js';
import { type DrawnIcon, iconTemplate } from './item-icon-view.js';
import { potionTint } from './potion-effects.js';
import { glintTexture, itemIcon, parseTextureIndex, type TextureIndex, type TextureSource } from './texture-index.js';
import { loadTexture } from './texture-loader.js';

/** Optional potion effects and colour for tinting a potion's liquid layer */
export interface PotionAppearance {
    readonly effects?: readonly PotionEffect[] | undefined;
    readonly color?: number | undefined;
}

/** The texture index, loaded once (a failure is tried again the next time); without it items show letters */
const textureIndex = new LoadCache<TextureIndex>();

/** The texture index's key in its cache: there is one */
const TEXTURE_INDEX = 'item-textures.json';

/**
 * Fetch the texture index
 * @returns It, or undefined when it can't be had
 */
async function fetchIndex(): Promise<TextureIndex | undefined> {
    try {
        const response = await fetch(`${import.meta.env.BASE_URL}item-textures.json`);
        return response.ok ? parseTextureIndex(await response.json()) : undefined;
    } catch {
        return undefined;
    }
}

/**
 * The texture index, fetched once next to the config; a failure is told, and
 * tried again the next time the view or a map asks for it
 * @returns It, or undefined
 */
export async function loadTextureIndex(): Promise<TextureIndex | undefined> {
    const loaded = textureIndex.loaded(TEXTURE_INDEX);
    const index = await textureIndex.load(TEXTURE_INDEX, fetchIndex);
    // Told by the load that failed, not by every card waiting for it
    if (!index && loaded === undefined) { showToast({ message: 'Couldn\u2019t load the item pictures. The collectables show without them.', tone: 'alert' }); }
    return index;
}

/**
 * Load an item's textures
 * @param index - The texture index
 * @param item - The stack
 * @param potion - Optional potion effects and custom colour for tinting
 * @returns Its icon, loaded, or undefined when the index can't draw it or a texture can't be had
 */
export async function drawnIcon(index: TextureIndex, item: Readonly<Item>, potion: PotionAppearance = {}): Promise<DrawnIcon | undefined> {
    const icon = itemIcon(index, item.type);
    if (!icon) { return undefined; }
    const enchanted = Object.keys(item.enchant ?? {}).length > 0;
    const glintSource = enchanted ? glintTexture(index) : undefined;
    const load = async (source: TextureSource | undefined): Promise<string | undefined> => (source ? loadTexture(index.jar, source) : undefined);
    const glint = await load(glintSource);
    if (icon.kind === 'cube') {
        const [top, left, right] = await Promise.all(icon.faces.map(load));
        return top && left && right ? { kind: 'cube', faces: [top, left, right], glint } : undefined;
    }
    const layers = await Promise.all(icon.layers.map(load));
    const loaded = layers.filter(layer => layer !== undefined);
    const tint = isPotionType(item.type) ? potionTint(potion.effects ?? [], potion.color) : undefined;
    return loaded.length === layers.length ? { kind: 'flat', layers: loaded, glint, tint } : undefined;
}

/**
 * Draw an item into a map tile slot: its first letter at once, its textures once loaded
 * @param slot - The tile's picture slot
 * @param item - The Minecraft item
 * @param name - Display name (for the fallback letter)
 * @param options - Optional restore flag (undo mapping rules) and potion tinting
 * @param options.restore - When true, undo `trade_conversions.json` mapping rules first
 * @param options.potion - Optional potion effects and custom colour
 */
export function drawItemOnMap(slot: HTMLElement, item: Readonly<Item>, name: string, options: { readonly restore?: boolean; readonly potion?: PotionAppearance } = {}): void {
    renderTemplate(html`<span class="item-icon">${iconTemplate(undefined, name)}</span>`, slot);
    const ready = options.restore === true
        ? Promise.all([loadTextureIndex(), loadRestore()]).then(([index, undo]) => (index ? drawnIcon(index, undo(item), options.potion) : undefined))
        : loadTextureIndex().then(async index => (index ? drawnIcon(index, item, options.potion) : undefined));
    void ready.then((icon) => {
        if (icon) { renderTemplate(html`<span class="item-icon">${iconTemplate(icon, name)}</span>`, slot); }
    });
}
