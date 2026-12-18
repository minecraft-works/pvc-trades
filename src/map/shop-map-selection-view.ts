/**
 * What the shop map dialog keeps between its sessions, and what is selected
 * on it: a shop (its pin and details), a player, or nothing; and where the
 * Map view's map looked, so it looks there again when shown again (ADR-058).
 * Lazy, with the map.
 *
 * @module map/shop-map-selection-view
 */

import type { ShopPosition } from './result-shops.js';
import type { ResultShop } from './result-shops.js';
import { describeResults, type MapLook, readMapLook, type ResultsMapView } from './results-map.js';
import type { MapElements, MapSession, SessionContent } from './shop-map-session-view.js';
import { getWorldId } from './worlds.js';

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
    /** Where the Map view's map looked when it last closed */
    lastLook: MapLook | undefined;
}

/**
 * Where the Map view's map looks now, or looked when it last closed
 * @param state - The dialog's state
 * @returns Where, if it showed
 */
export function readLook(state: MapDialogState): MapLook | undefined {
    const { shown, session } = state;
    if (shown?.inPage && session) { state.lastLook = readMapLook(session.map, shown.content.worldId, shown.content.center); }
    return state.lastLook;
}

/**
 * Make a shop dot the selected shop: move the pin there and show its details.
 * Any selected player is deselected.
 * @param state - The dialog's state
 * @param shop - Clicked shop
 * @param content - What the map shows: it shows the shop's details
 */
export function selectShop(state: MapDialogState, shop: ResultShop, content: SessionContent): void {
    const { session } = state;
    session?.players.select(undefined);
    content.showShop(shop);
    if (!session) { return; }
    session.markers.pin.setOpacity(1);
    session.markers.select(shop);
    session.map.panTo(session.markers.pin.getLatLng());
}

/**
 * Select the Map view's shop at a place, or none (Back and Forward over the shops picked on it)
 * @param state - The dialog's state
 * @param position - The shop's place, or undefined for none
 * @returns False when the shop has no dot on the map shown (another world): the caller shows it
 */
export function selectResultShop(state: MapDialogState, position: ShopPosition | undefined): boolean {
    const { shown, session } = state;
    if (!shown?.inPage || !session) { return true; }
    const { elements, content } = shown;
    if (!position) {
        session.markers.pin.setOpacity(0);
        elements.coords.textContent = describeResults(shown.view, content.worldId);
        elements.shopInfo?.classList.add('hidden');
        return true;
    }
    const shop = content.shops.find(each => each.x === position.x && each.y === position.y && each.z === position.z && getWorldId(each.world) === content.worldId);
    if (!shop) { return false; }
    selectShop(state, shop, content);
    return true;
}
