/**
 * The history entry of a map opened as a modal (ADR-058): the place it shows
 * and the dialog it came from, on top of the entry it follows. Pure; lazy,
 * with the modal map's history.
 *
 * @module views/map-entry
 */

import { isShopPlace, type ShopPlace } from './views.js';

/** A place a map opened as a modal shows: a shop alone, or a titled place (where map art hangs) */
export interface MapPlace extends ShopPlace {
    readonly title?: string | undefined;
    /** Optional singular/plural noun for a placed item (e.g. picture, collectable) */
    readonly noun?: readonly [string, string] | undefined;
}

/**
 * The history entry of a map opened as a modal (a route stop, a flip's shop,
 * where a picture hangs): Back closes it and opens the dialog it came from again
 */
export interface MapEntryState {
    /** The places it shows: one (a shop, a picture's frame), or several (everywhere an item was seen) */
    readonly places: readonly MapPlace[];
    /** The id of the modal dialog it was opened from */
    readonly dialog: string | undefined;
}

/**
 * The modal map a history entry shows, if it shows one
 * @param state - `history.state`
 * @returns It, or undefined for an entry without one
 */
export function readMapEntry(state: unknown): MapEntryState | undefined {
    if (typeof state !== 'object' || state === null || !('modalMap' in state)) { return undefined; }
    const listed: unknown = state.modalMap;
    const places = (Array.isArray(listed) ? listed : [listed]).flatMap((place: unknown) => isShopPlace(place) ? [readPlace(place)] : []);
    if (places.length === 0) { return undefined; }
    const dialog = 'mapDialog' in state && typeof state.mapDialog === 'string' ? state.mapDialog : undefined;
    return { places, dialog };
}

/**
 * A place of a modal map's entry
 * @param place - A shop's place, maybe titled
 * @returns It, with its title if it has one
 */
function readPlace(place: ShopPlace): MapPlace {
    const title = 'title' in place && typeof place.title === 'string' ? place.title : undefined;
    return { x: place.x, y: place.y, z: place.z, world: place.world, title, ...(place.tradeKey !== undefined && { tradeKey: place.tradeKey }) };
}

/**
 * The history state of a modal map's entry: the entry it is made from, with the map
 * @param current - `history.state` of the entry it follows (a view's entry keeps working under it)
 * @param entry - The map and the dialog it came from
 * @returns The state to push
 */
export function mapEntryState(current: unknown, entry: MapEntryState): object {
    const base = typeof current === 'object' && current !== null ? current : {};
    return { ...base, modalMap: entry.places, mapDialog: entry.dialog };
}
