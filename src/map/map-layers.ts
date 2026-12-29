/**
 * The Map view's layers (ADR-058 §2a): players, the search's player shops,
 * its admin shops and, for
 * each gallery view (Collectables, Art), its items, each on or off apart.
 * A gallery's layer shows its items in the search's shops, where players
 * placed them, or both, drawn as themselves (where: layerSpots in
 * views/gallery-filter.ts, shared with the galleries' code). Pure; lazy, with the maps.
 *
 * @module map/map-layers
 */

import * as v from 'valibot';

import { isAdminShop } from '../search/shop-filter.js';
import type { ViewShow } from '../views/gallery-filter.js';

/** A gallery's layer: on or off, and which of its items it shows */
export interface GalleryLayer {
    readonly on: boolean;
    readonly show: ViewShow;
}

/** Map view layout mode: one world at a time, or Overworld and Nether side-by-side */
export type MapViewMode = 'single' | 'double';

/** What the Map view shows, each on its own */
export interface MapLayers {
    readonly viewMode: MapViewMode;
    readonly players: boolean;
    /** The players' shops (stored as `shops`, from before admin shops were a layer of their own) */
    readonly shops: boolean;
    /** The server's admin shops */
    readonly adminShops: boolean;
    /** Personal bookmarks */
    readonly bookmarks: boolean;
    /** By gallery view id; a gallery not listed is off */
    readonly galleries: Readonly<Record<string, GalleryLayer>>;
}

/** Players, shops and bookmarks, as the map shows them; the galleries off until chosen */
export const DEFAULT_MAP_LAYERS: MapLayers = { viewMode: 'single', players: true, shops: true, adminShops: true, bookmarks: true, galleries: {} };

/** A gallery's layer until chosen: off, showing all once turned on */
const DEFAULT_GALLERY_LAYER: GalleryLayer = { on: false, show: 'all' };

const GalleryLayerSchema = v.object({ on: v.boolean(), show: v.picklist(['shops', 'placed', 'all']) });

const MapLayersSchema = v.object({
    viewMode: v.optional(v.picklist(['single', 'double']), 'single'),
    players: v.optional(v.boolean(), true),
    shops: v.optional(v.boolean(), true),
    adminShops: v.optional(v.boolean(), true),
    bookmarks: v.optional(v.boolean(), true),
    galleries: v.optional(v.record(v.string(), GalleryLayerSchema), {}),
});

/**
 * The layers as stored
 * @param data - Parsed JSON, any shape
 * @returns Them, or the defaults when they aren't layers
 */
export function parseMapLayers(data: unknown): MapLayers {
    const parsed = v.safeParse(MapLayersSchema, data);
    return parsed.success ? parsed.output : DEFAULT_MAP_LAYERS;
}

/**
 * A gallery's layer
 * @param layers - The layers
 * @param id - The gallery view's id
 * @returns Its choice, off when never chosen
 */
export function galleryLayer(layers: MapLayers, id: string): GalleryLayer {
    return layers.galleries[id] ?? DEFAULT_GALLERY_LAYER;
}

/**
 * The layers with a gallery's layer changed
 * @param layers - The layers
 * @param id - The gallery view's id
 * @param change - What changes: on or off, which items
 * @returns The new layers
 */
export function withGalleryLayer(layers: MapLayers, id: string, change: Partial<GalleryLayer>): MapLayers {
    return { ...layers, galleries: { ...layers.galleries, [id]: { ...galleryLayer(layers, id), ...change } } };
}

/**
 * The galleries whose layer is on
 * @param layers - The layers
 * @param ids - The gallery views that have a layer, in the tabs' order
 * @returns Each one on, with its choice
 */
export function galleriesOn(layers: MapLayers, ids: readonly string[]): readonly { readonly id: string; readonly show: ViewShow }[] {
    return ids.flatMap((id) => {
        const layer = galleryLayer(layers, id);
        return layer.on ? [{ id, show: layer.show }] : [];
    });
}

/**
 * The shops whose layer is on: the players' and the admin shops apart
 * @param shops - The search's shops
 * @param layers - The layers
 * @returns Those shown, in their order
 */
export function shopsOfLayers<T extends { readonly shopOwner?: string | undefined }>(shops: readonly T[], layers: MapLayers): readonly T[] {
    if (layers.shops && layers.adminShops) { return shops; }
    return shops.filter(shop => (isAdminShop(shop) ? layers.adminShops : layers.shops));
}

/**
 * Whether no shop layer is on
 * @param layers - The layers
 * @returns True with the players' and the admin shops both off
 */
export function shopLayersOff(layers: MapLayers): boolean {
    return !layers.shops && !layers.adminShops;
}
