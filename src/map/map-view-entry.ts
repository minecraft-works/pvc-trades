/**
 * What a history entry of the Map view says about its map (ADR-058): where
 * it looked, the shop selected and the group spread around its spot. The
 * page writes these entries itself, so a small check does instead of a
 * schema. Pure; lazy, with the map.
 *
 * @module map/map-view-entry
 */

import { isShopPlace, type ShopPlace } from '../views/views.js';

/** Where a map looked, in blocks, so it can look there again (another session, another centre tile) */
export interface MapLook {
    readonly worldId: string;
    readonly x: number;
    readonly z: number;
    readonly zoom: number;
}

/** The Map view's map as a history entry has it */
export interface MapViewEntry {
    /** The shop selected; undefined for none */
    readonly shop: ShopPlace | undefined;
    /** Where the map looked; undefined when the entry doesn't say */
    readonly look: MapLook | undefined;
    /** The shops of an opened group, spread around their spot */
    readonly spread: readonly ShopPlace[];
}

/**
 * Whether a value is where a map looked
 * @param value - The value
 * @returns True for a world and numbers x, z and zoom
 */
function isMapLook(value: unknown): value is MapLook {
    if (typeof value !== 'object' || value === null) { return false; }
    const look: Partial<Record<keyof MapLook, unknown>> = value;
    return typeof look.worldId === 'string' && [look.x, look.z, look.zoom].every(part => typeof part === 'number' && Number.isFinite(part));
}

/**
 * Read what a history entry says about the Map view's map
 * @param state - `history.state`
 * @returns The selected shop, the look and the spread group; nothing for an entry that says nothing
 */
export function readMapViewEntry(state: unknown): MapViewEntry {
    const entry: Partial<Record<keyof MapViewEntry, unknown>> = typeof state === 'object' && state !== null ? state : {};
    return {
        shop: isShopPlace(entry.shop) ? entry.shop : undefined,
        look: isMapLook(entry.look) ? entry.look : undefined,
        spread: Array.isArray(entry.spread) ? entry.spread.filter(place => isShopPlace(place)) : [],
    };
}

/**
 * Whether a shop stands at a place
 * @param shop - The shop
 * @param place - The place
 * @returns True for the same block in the same world
 */
export function isAtPlace(shop: ShopPlace, place: ShopPlace): boolean {
    return shop.x === place.x && shop.y === place.y && shop.z === place.z && shop.world === place.world;
}

/**
 * A shop's place alone, for a history entry
 * @param shop - The shop
 * @returns Its x, y, z and world
 */
export function placeOf(shop: ShopPlace): ShopPlace {
    return { x: shop.x, y: shop.y, z: shop.z, world: shop.world };
}
