/**
 * The Map view (ADR-058): the results map, opened in the page in place of the
 * trades instead of as a modal, fitted to the results (its tab) or on one
 * shop, selected (a clicked row). Its ✕, Escape and Back go back to the view
 * before. It follows the search while it shows (a
 * moment after the typing stops, so the tiles aren't fetched at every key),
 * but only when the search shows other shops, or names them otherwise: a
 * search in the background (the shop data's refresh, the price trends) leaves
 * the map, and where the player moved it, as it is; so does showing it again\n * after another view (its zoom and place are kept). A shop picked on it is a\n * history entry, and so is a group opened; zooming and moving aren't (they\n * are kept in the entry). It comes back after a
 * modal map that took its place (a route stop from the cart) closes. Its tab
 * counts the search's shops. Its Layers menu chooses what it shows (players,
 * shops, and the galleries' items drawn as themselves; ADR-058 §2a): the map
 * draws again itself when they change (map/shop-map-dialog.ts).
 *
 * @module app/map-view-setup
 */

import { SELECTORS } from '../constants/selectors.js';
import { VIEW_TIMING } from '../constants/thresholds.js';
import type { ShopPosition } from '../map/result-shops.js';
import { searchScopeStore } from '../stores/index.js';
import { countShops, shopSetKey } from '../views/views.js';
import type { App } from './app.js';
import { readSearchFields } from './dom.js';

/**
 * What the map shows for the search now: its texts (the map's title), its
 * shops and the Nearby circle (the layers' items follow the texts and shops)
 * @param app - The app's handlers
 * @returns It, as one text
 */
function drawnKey(app: App): string {
    const { buy, pay } = readSearchFields();
    const shops = shopSetKey(app.renderer.getResults().map(result => result.trade));
    return JSON.stringify([buy.trim(), pay.trim(), shops, searchScopeStore.get().nearby ?? 'no nearby']);
}

/**
 * Enable the Map view's tab: call after the first data load
 * @param app - The app's handlers
 */
export function startMapView(app: App): void {
    const dialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    if (!dialog) { return; }
    let refresh: ReturnType<typeof setTimeout> | undefined;
    /** What the map drew last */
    let drawn = '';
    const shown = (): boolean => app.views.current() === 'map';
    const draw = (shop?: ShopPosition): void => {
        // The same search: the map looks where it looked (zoomed and moved as it was left)
        const key = drawnKey(app);
        const look = key === drawn ? app.shopMapDialog.readLook() : undefined;
        drawn = key;
        app.shopMapDialog.showResultsView({ shop, look });
    };
    dialog.addEventListener('close', () => {
        // A modal map that took the view's place closed, the view still shows: its map comes back
        if (shown() && !dialog.open) { draw(); }
    });
    app.views.setCounter('map', countShops);
    app.views.enable('map', {
        leavesOnEscape: true,
        show: draw,
        restore: (entry) => { app.shopMapDialog.restoreResultsView(entry); },
        hide: () => {
            clearTimeout(refresh);
            if (dialog.open && !dialog.matches(':modal')) { dialog.close(); }
        },
        searched: () => {
            clearTimeout(refresh);
            refresh = setTimeout(() => { if (shown() && drawnKey(app) !== drawn) { draw(); } }, VIEW_TIMING.MAP_REFRESH_MS);
        },
    });
}
