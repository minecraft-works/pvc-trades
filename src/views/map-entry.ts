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
}

/**
 * The history entry of a map opened as a modal (a route stop, a flip's shop,
 * where a picture hangs): Back closes it and opens the dialog it came from again
 */
export interface MapEntryState {
    readonly place: MapPlace;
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
    const place = state.modalMap;
    if (!isShopPlace(place)) { return undefined; }
    const title = 'title' in place && typeof place.title === 'string' ? place.title : undefined;
    const dialog = 'mapDialog' in state && typeof state.mapDialog === 'string' ? state.mapDialog : undefined;
    return { place: { x: place.x, y: place.y, z: place.z, world: place.world, title }, dialog };
}

/**
 * The history state of a modal map's entry: the entry it is made from, with the map
 * @param current - `history.state` of the entry it follows (a view's entry keeps working under it)
 * @param entry - The map and the dialog it came from
 * @returns The state to push
 */
export function mapEntryState(current: unknown, entry: MapEntryState): object {
    const base = typeof current === 'object' && current !== null ? current : {};
    return { ...base, modalMap: entry.place, mapDialog: entry.dialog };
}
