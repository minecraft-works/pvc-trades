/**
 * A map opened as a modal (a route stop from the cart, a flip's shop, where a
 * picture or a collectable hangs) is a history entry (ADR-058, kept by
 * app/modal-history.ts, ADR-063): Back, its ✕, Escape and its backdrop close
 * it, and what was under it is there again (the cart opens again); Forward
 * opens it again. With any other modal open, Back and Forward still go
 * through the page beneath it.
 *
 * @module app/modal-map-history
 */

import { DIALOG_IDS, SELECTORS } from '../constants/selectors.js';
import { giveWay } from '../dialogs/dialog-utilities.js';
import type { PlacedMark } from '../map/result-shops.js';
import { type MapEntryState, mapEntryState, type MapPlace, readMapEntry } from '../views/map-entry.js';
import type { App } from './app.js';
import { createModalHistory } from './modal-history.js';

/**
 * The map dialog when it is open as a modal
 * @returns It, or undefined
 */
function openModalMap(): HTMLDialogElement | undefined {
    const dialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    return dialog?.open && dialog.matches(':modal') ? dialog : undefined;
}

/** Open the modal map with a history entry, and close it */
export interface ModalMapHistory {
    /** Open the map on its places (one, or several to see all at once), with an entry; drawn as the item when `draw` is given */
    readonly open: (places: readonly MapPlace[], draw?: PlacedMark['draw']) => void;
    /** Close it: Back when the entry is the map's */
    readonly close: () => void;
}

/**
 * Wire the modal map's history: call once, with the map's opener (lazy, with the map's code)
 * @param app - The app's handlers
 * @param open - Open the map on its places, as a modal (without an entry), drawn as the item when `draw` is given
 * @returns Open the map on a place with an entry, and close it (Back when the entry is the map's)
 */
export function createModalMapHistory(app: App, open: (places: readonly MapPlace[], draw?: PlacedMark['draw']) => void): ModalMapHistory {
    // How the item at the places is drawn: a function the entry can't hold, kept here for Forward
    const draws = new Map<string, PlacedMark['draw']>();
    const entries = createModalHistory<MapEntryState>({
        read: readMapEntry,
        write: mapEntryState,
        show: (entry) => {
            // Forward to it: the cart it came from gives way again
            const cart = document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.CART}`);
            if (entry.dialog === DIALOG_IDS.CART && cart) {
                app.mapOpenedFromCart = true;
                giveWay(cart);
            }
            open(entry.places, draws.get(JSON.stringify(entry.places)));
        },
        // Back from the map's entry: it closes (the cart it came from opens again)
        hide: () => { openModalMap()?.close(); },
    });
    return {
        open: (places, draw) => {
            if (draw) { draws.set(JSON.stringify(places), draw); }
            entries.open({ places, dialog: app.mapOpenedFromCart ? DIALOG_IDS.CART : undefined });
        },
        close: () => { entries.dismiss(); },
    };
}
