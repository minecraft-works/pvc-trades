/**
 * The Map view (ADR-058): the results map, opened in the page in place of the
 * trades instead of as a modal. It follows the search while it shows (a
 * moment after the typing stops, so the tiles aren't fetched at every key),
 * but only when the search shows other shops, or names them otherwise: a
 * search in the background (the shop data's refresh, the price trends) leaves
 * the map, and where the player moved it, as it is. It comes back after a
 * modal map that took its place (a route stop from the cart) closes. Its tab
 * counts the search's shops.
 *
 * @module app/map-view-setup
 */

import { SELECTORS } from '../constants/selectors.js';
import { VIEW_TIMING } from '../constants/thresholds.js';
import { searchScopeStore } from '../stores/index.js';
import { countShops, shopSetKey } from '../views/views.js';
import type { App } from './app.js';
import { readSearchFields } from './dom.js';

/**
 * What the map shows for the search now: its texts (the map's title), its shops and the Nearby circle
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
    const draw = (): void => {
        drawn = drawnKey(app);
        app.shopMapDialog.showResultsView();
    };
    dialog.addEventListener('close', () => {
        // A modal map that took the view's place closed, the view still shows: its map comes back
        if (shown() && !dialog.open) { draw(); }
    });
    app.views.setCounter('map', countShops);
    app.views.enable('map', {
        show: draw,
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
