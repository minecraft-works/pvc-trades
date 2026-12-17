/**
 * The Map view (ADR-058): the results map, opened in the page in place of the
 * trades instead of as a modal. It follows the search while it shows (a
 * moment after the typing stops, so the tiles aren't fetched at every key),
 * and comes back after a modal map that took its place (a route stop from
 * the cart) closes. Its tab counts the search's shops.
 *
 * @module app/map-view-setup
 */

import { SELECTORS } from '../constants/selectors.js';
import { VIEW_TIMING } from '../constants/thresholds.js';
import { countShops } from '../views/views.js';
import type { App } from './app.js';

/**
 * Enable the Map view's tab: call after the first data load
 * @param app - The app's handlers
 */
export function startMapView(app: App): void {
    const dialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    if (!dialog) { return; }
    let refresh: ReturnType<typeof setTimeout> | undefined;
    const shown = (): boolean => app.views.current() === 'map';
    dialog.addEventListener('close', () => {
        // A modal map that took the view's place closed, the view still shows: its map comes back
        if (shown() && !dialog.open) { app.shopMapDialog.showResultsView(); }
    });
    app.views.setCounter('map', countShops);
    app.views.enable('map', {
        show: () => { app.shopMapDialog.showResultsView(); },
        hide: () => {
            clearTimeout(refresh);
            if (dialog.open && !dialog.matches(':modal')) { dialog.close(); }
        },
        searched: () => {
            clearTimeout(refresh);
            refresh = setTimeout(() => { if (shown()) { app.shopMapDialog.showResultsView(); } }, VIEW_TIMING.MAP_REFRESH_MS);
        },
    });
}
