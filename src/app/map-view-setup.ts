/**
 * The Map view (ADR-058): the results map, opened in the page in place of the
 * trades instead of as a modal, fitted to the results (its tab) or on one
 * shop, selected (a clicked row). Its ✕, Escape and Back go back to the view
 * before. It follows the search while it shows (a moment after the typing
 * stops, so the tiles aren't fetched at every key), keeping where the player
 * zoomed and moved it unless their search found other shops (views/map-draw.ts,
 * ADR-061): the shop data's refresh, a search that finds the same shops and
 * showing it again after another view leave it looking where it looked. A
 * shop picked on it (a "+N" dot too) is a history entry, and so is the shop
 * put away (a click on the map's ground); zooming and moving aren't (they are kept in the entry). It comes back after a
 * modal map that took its place (a route stop from the cart) closes. Its tab
 * counts the search's shops. Its Layers menu chooses what it shows (players,
 * shops, and the galleries' items drawn as themselves; ADR-058 §2a): the map
 * shows them in place, where it looks (map/shop-map-dialog.ts).
 *
 * @module app/map-view-setup
 */

import { SELECTORS } from '../constants/selectors.js';
import { VIEW_TIMING } from '../constants/thresholds.js';
import type { ShopPosition } from '../map/result-shops.js';
import { searchScopeStore } from '../stores/index.js';
import { canonicalJson, mapDraw, type MapSearch } from '../views/map-draw.js';
import { countShops, shopSetKey } from '../views/views.js';
import type { App } from './app.js';
import { readSearchFields } from './dom.js';
import { getDistanceOrigin } from './nearby-setup.js';

/**
 * The search now, as the map draws it: what the player asked (its texts,
 * the map's title, and its scope, the Nearby circle with it), the shops
 * found, and where Nearby measures from ("me" walks)
 * @param app - The app's handlers
 * @returns It
 */
function currentSearch(app: App): MapSearch {
    const { buy, pay } = readSearchFields();
    const scope = searchScopeStore.get();
    return {
        query: canonicalJson([buy.trim(), pay.trim(), scope]),
        shops: shopSetKey(app.renderer.getResults().map(result => result.trade)),
        around: scope.nearby ? canonicalJson(getDistanceOrigin()) : '',
    };
}

/**
 * Enable the Map view's tab: call after the first data load
 * @param app - The app's handlers
 */
export function startMapView(app: App): void {
    const dialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    if (!dialog) { return; }
    let refresh: ReturnType<typeof setTimeout> | undefined;
    /** What the map drew for last */
    let drawn: MapSearch | undefined;
    const shown = (): boolean => app.views.current() === 'map';
    const draw = (shop?: ShopPosition, stay = false): void => {
        const now = currentSearch(app);
        // Typing while the map is open keeps zoom and pan (only filters the layers); opening the view for another search fits it
        const keep = stay || mapDraw(drawn, now) !== 'fit';
        drawn = now;
        app.shopMapDialog.showResultsView({ shop, keep });
    };
    dialog.addEventListener('close', () => {
        // A modal map that took the view's place closed, the view still shows: its map comes back
        if (shown() && !dialog.open) { draw(); }
    });
    app.views.setCounter('map', countShops);
    app.views.enable('map', {
        leavesOnEscape: true,
        show: (shop) => { draw(shop); },
        restore: (entry) => { app.shopMapDialog.restoreResultsView(entry); },
        hide: () => {
            clearTimeout(refresh);
            if (dialog.open && !dialog.matches(':modal')) { dialog.close(); }
        },
        searched: () => {
            clearTimeout(refresh);
            refresh = setTimeout(() => { if (shown() && mapDraw(drawn, currentSearch(app)) !== 'none') { draw(undefined, true); } }, VIEW_TIMING.MAP_REFRESH_MS);
        },
    });
}
