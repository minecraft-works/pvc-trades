/**
 * The Map view (ADR-058): the results map, opened in the page in place of the
 * trades instead of as a modal, fitted to the results (its tab) or on one
 * shop, selected (a clicked row). Its ✕, Escape and Back go back to the view
 * before. It follows the search while it shows (a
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
import type { ShopPosition } from '../map/result-shops.js';
import { searchScopeStore } from '../stores/index.js';
import { countShops, isPlainKey, shopSetKey } from '../views/views.js';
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
 * Whether Escape is the Map view's to leave it with: not typed into a field or a menu, no modal open
 * @param event - The key press
 * @returns True when it is
 */
function isLeavingKey(event: KeyboardEvent): boolean {
    if (event.key !== 'Escape' || event.defaultPrevented || !isPlainKey(event)) { return false; }
    const target = event.target instanceof Element ? event.target : undefined;
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"]')) { return false; }
    return document.querySelector('dialog:modal') === null;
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
        drawn = drawnKey(app);
        app.shopMapDialog.showResultsView(shop);
    };
    dialog.addEventListener('close', () => {
        // A modal map that took the view's place closed, the view still shows: its map comes back
        if (shown() && !dialog.open) { draw(); }
    });
    // Escape leaves the Map view, like its ✕ and Back
    document.addEventListener('keydown', (event) => {
        if (shown() && isLeavingKey(event)) {
            event.preventDefault();
            app.views.back();
        }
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
