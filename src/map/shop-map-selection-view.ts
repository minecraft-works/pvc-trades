/**
 * What the shop map dialog keeps between its sessions, and what is selected
 * on it: a shop (its pin and details), a player, or nothing (a click on the
 * map's ground); and where the
 * Map view's map looked, so it looks there
 * again when shown again and when Back or Forward returns to an entry
 * (ADR-058). Lazy, with the map.
 *
 * @module map/shop-map-selection-view
 */

import { toLeafletCoordsRelative } from './map-math.js';
import { isAtPlace, type MapLook, type MapViewEntry, placeOf, readMapViewEntry } from './map-view-entry.js';
import type { ResultShop } from './result-shops.js';
import { describeResults, readMapLook, type ResultsMapView } from './results-map.js';
import { flyMapTo } from './shop-map-groups.js';
import type { MapElements, MapSession, SessionContent } from './shop-map-session-view.js';
import { TILE_CONFIG } from './tile-loader.js';
import { getWorldDisplayName, getWorldId } from './worlds.js';

/** What the open map shows */
export interface ShownMap {
    readonly elements: MapElements;
    readonly content: SessionContent;
    /** The results it shows the shops of */
    readonly view: ResultsMapView;
    /** The Map view's, in the page; else a modal */
    readonly inPage: boolean;
}

/** What the map dialog keeps between sessions */
export interface MapDialogState {
    /** The open map, set once Leaflet has loaded */
    session: MapSession | undefined;
    /** Aborted when the open map closes: ends the session and its listeners */
    sessionController: AbortController | undefined;
    /** What the results map's world toggle does now, if it shows */
    showNextWorld: (() => void) | undefined;
    /** What the open map shows */
    shown: ShownMap | undefined;
    /** The shop selected on it, if any */
    selected: ResultShop | undefined;
    /** The player selected on it instead, if any */
    player: string | undefined;
    /** Where the Map view's map looks, and the shop selected on it: now, or when it last showed */
    last: MapViewEntry;
}

/**
 * What the Map view's map shows now, or showed when it last closed (a modal
 * map that took its place leaves it as it was): where it looks and the shop selected
 * @param state - The dialog's state
 * @returns Them, each undefined before it showed
 */
export function readView(state: MapDialogState): MapViewEntry {
    const { shown, session, selected } = state;
    if (shown?.inPage && session) {
        state.last = { look: readMapLook(session.map, shown.content.worldId, shown.content.center), shop: selected && placeOf(selected) };
    }
    return state.last;
}

/**
 * Where the Map view's map looks now, or looked when it last closed
 * @param state - The dialog's state
 * @returns Where, if it showed
 */
export function readLook(state: MapDialogState): MapLook | undefined {
    return readView(state).look;
}

/**
 * Make a shop dot the selected shop: move the pin there and show its details.
 * Any selected player is deselected.
 * @param state - The dialog's state
 * @param shop - Clicked shop
 * @param content - What the map shows: it shows the shop's details
 * @param pan - Bring it into the middle (a click; not when Back returns to it)
 */
export function selectShop(state: MapDialogState, shop: ResultShop, content: SessionContent, pan = true): void {
    const { session } = state;
    state.selected = shop;
    state.player = undefined;
    session?.players.select(undefined);
    content.showShop(shop);
    if (!session) { return; }
    session.markers.select(shop);
    if (pan) { session.map.panTo(session.markers.pin.getLatLng()); }
}

/**
 * Select no shop and no player: the map's summary shows again, and the card goes
 * (a click on the map's ground, or Back to an entry without a shop)
 * @param state - The dialog's state
 * @param shown - What the map shows
 */
export function deselect(state: MapDialogState, shown: ShownMap): void {
    state.selected = undefined;
    state.player = undefined;
    state.session?.players.select(undefined);
    state.session?.markers.deselect();
    if (shown.inPage) {
        shown.elements.coords.textContent = '';
        shown.elements.coords.classList.add('hidden');
    } else {
        shown.elements.coords.textContent = describeResults(shown.view, shown.content.worldId);
        shown.elements.coords.classList.remove('hidden');
    }
    shown.elements.shopInfo?.classList.add('hidden');
}

/**
 * Restore the resting bottom coordinates label after the pointer leaves the map:
 * selected shop/player coordinates, modal places summary, or hidden on the Map view.
 * @param state - The dialog's state
 * @param elements - Map dialog elements
 */
export function restoreRestingCoords(state: MapDialogState, elements: MapElements): void {
    const { selected, player, shown } = state;
    if (selected) {
        elements.coords.textContent = `${getWorldDisplayName(selected.world)}: ${selected.x}, ${selected.y}, ${selected.z}`;
        elements.coords.classList.remove('hidden');
        return;
    }
    if (player !== undefined) {
        const current = state.session?.players.getPlayer(player);
        if (current) {
            elements.coords.textContent = `${getWorldDisplayName(current.world)}: ${Math.round(current.x)}, ${Math.round(current.y)}, ${Math.round(current.z)}`;
            elements.coords.classList.remove('hidden');
            return;
        }
    }
    if (shown && !shown.inPage) {
        elements.coords.textContent = describeResults(shown.view, shown.content.worldId);
        elements.coords.classList.remove('hidden');
        return;
    }
    elements.coords.textContent = '';
    elements.coords.classList.add('hidden');
}

/**
 * Whether the map looks (nearly) where a look says
 * @param state - The dialog's state
 * @param look - The look
 * @returns True within a block and a hundredth of a zoom level
 */
export function looksAt(state: MapDialogState, look: MapLook): boolean {
    const now = readLook(state);
    return now?.worldId === look.worldId && Math.abs(now.zoom - look.zoom) < 0.01 && Math.hypot(now.x - look.x, now.z - look.z) < 1;
}

/**
 * Back or Forward within the Map view: fly to where the entry's map looked,
 * then select its shop (or none)
 * @param state - The dialog's state
 * @param raw - `history.state` of the entry
 * @returns False when the entry's shop has no dot on the map shown (another world): the caller shows it
 */
export function restoreEntry(state: MapDialogState, raw: unknown): boolean {
    const { shown, session } = state;
    if (!shown?.inPage || !session) { return true; }
    const entry = readMapViewEntry(raw);
    const { content } = shown;
    const shop = entry.shop && content.shops.find(each => entry.shop !== undefined && isAtPlace(each, entry.shop) && getWorldId(each.world) === content.worldId);
    if (entry.shop && !shop) { return false; }
    const apply = (): void => {
        if (shop) { selectShop(state, shop, content, false); } else { deselect(state, shown); }
    };
    const { look } = entry;
    if (look?.worldId !== content.worldId || looksAt(state, look)) {
        apply();
        return true;
    }
    session.map.once('moveend', apply);
    flyMapTo(session.map, toLeafletCoordsRelative(look.x, look.z, content.center.tileX, content.center.tileZ, TILE_CONFIG.tileSize), look.zoom);
    return true;
}
