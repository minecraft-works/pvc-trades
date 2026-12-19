/**
 * A map opened as a modal (a route stop from the cart, a flip's shop, where a
 * picture or a collectable hangs) is a history entry (ADR-058): Back, its ✕,
 * Escape and its backdrop close it, and what was under it is there again (the
 * cart opens again); Forward opens it again. With any other modal open, Back
 * and Forward still go through the page beneath it.
 *
 * @module app/modal-map-history
 */

import { DIALOG_IDS, SELECTORS } from '../constants/selectors.js';
import { mapEntryState, type MapPlace, readMapEntry } from '../views/map-entry.js';
import type { App } from './app.js';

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
    /** Open the map on its places (one, or several to see all at once), with an entry */
    readonly open: (places: readonly MapPlace[]) => void;
    /** Close it: Back when the entry is the map's */
    readonly close: () => void;
}

/**
 * Wire the modal map's history: call once, with the map's opener (lazy, with the map's code)
 * @param app - The app's handlers
 * @param open - Open the map on its places, as a modal (without an entry)
 * @returns Open the map on a place with an entry, and close it (Back when the entry is the map's)
 */
export function createModalMapHistory(app: App, open: (places: readonly MapPlace[]) => void): ModalMapHistory {
    globalThis.addEventListener('popstate', () => {
        const entry = readMapEntry(history.state);
        if (!entry) {
            // Back from the map's entry: it closes (the cart it came from opens again)
            openModalMap()?.close();
            return;
        }
        // Forward to it: the cart it came from gives way again
        if (entry.dialog === DIALOG_IDS.CART) {
            app.mapOpenedFromCart = true;
            document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.CART}`)?.close();
        }
        open(entry.places);
    });
    return {
        open: (places) => {
            const dialog = app.mapOpenedFromCart ? DIALOG_IDS.CART : undefined;
            history.pushState(mapEntryState(history.state, { places, dialog }), '', globalThis.location.href);
            open(places);
        },
        close: () => {
            if (readMapEntry(history.state)) { history.back(); } else { openModalMap()?.close(); }
        },
    };
}
