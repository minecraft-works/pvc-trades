/**
 * The Map view's layers (ADR-058 §2a): players, the search's shops and, for
 * each gallery view (Collectables, Art), its items, each on or off apart.
 * A gallery's layer shows its items in the search's shops, where players
 * placed them, or both, drawn as themselves. Pure; lazy, with the maps.
 *
 * @module map/map-layers
 */

import * as v from 'valibot';

import type { ViewShow } from '../views/gallery-filter.js';
import type { ShopPosition } from './result-shops.js';
import { getWorldId } from './worlds.js';

/** A gallery's layer: on or off, and which of its items it shows */
export interface GalleryLayer {
    readonly on: boolean;
    readonly show: ViewShow;
}

/** What the Map view shows, each on its own */
export interface MapLayers {
    readonly players: boolean;
    readonly shops: boolean;
    /** By gallery view id; a gallery not listed is off */
    readonly galleries: Readonly<Record<string, GalleryLayer>>;
}

/** Players and shops, as the map always showed them; the galleries off until chosen */
export const DEFAULT_MAP_LAYERS: MapLayers = { players: true, shops: true, galleries: {} };

/** A gallery's layer until chosen: off, showing all once turned on */
const DEFAULT_GALLERY_LAYER: GalleryLayer = { on: false, show: 'all' };

const GalleryLayerSchema = v.object({ on: v.boolean(), show: v.picklist(['shops', 'placed', 'all']) });

const MapLayersSchema = v.object({
    players: v.optional(v.boolean(), true),
    shops: v.optional(v.boolean(), true),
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

/** An item of a gallery as its layer sees it */
export interface LayerItem {
    /** The item's key in its gallery */
    readonly key: string;
    /** The search's trades of it: where it is in the shops */
    readonly trades: readonly ShopPosition[];
    /** Where players saw it placed: item frames, displays, walls */
    readonly places: readonly ShopPosition[];
}

/** A place on the map where a layer draws an item */
export interface LayerSpot extends ShopPosition {
    /** The same while it shows the same item at the same place */
    readonly key: string;
}

/**
 * Where a layer draws an item: at each shop of the search that trades it
 * (once a shop), where players placed it, or both
 * @param item - The item, of those its gallery shows with this choice
 * @param show - The layer's choice
 * @returns The places, shops first
 *
 * @example
 * layerSpots({ key: 'egg', trades: [shop, shop], places: [frame] }, 'all').length // 2
 */
export function layerSpots(item: LayerItem, show: ViewShow): readonly LayerSpot[] {
    const spotOf = (where: string) => (position: ShopPosition): LayerSpot => {
        const { x, y, z, world } = position;
        return { x, y, z, world, key: `${item.key}@${where}:${String(x)},${String(y)},${String(z)},${getWorldId(world)}` };
    };
    const shops = show === 'placed' ? [] : item.trades.map(spotOf('shop'));
    const placed = show === 'shops' ? [] : item.places.map(spotOf('placed'));
    return [...new Map([...shops, ...placed].map(spot => [spot.key, spot])).values()];
}
