/**
 * Opens the Map Art view for the rows (map-art-rows.ts), loading its code on
 * demand (ADR-021): the view's code stays out of the history updates' chunk,
 * and the rows know only {@link MapArtPageOpener}. A failed load is told and
 * tried again at the next use.
 *
 * @module map-art/map-art-page-loader
 */

import type { App } from '../app/app.js';
import { loadOnceKeeping } from '../app/load-once.js';
import { toastLoadFailure } from '../rendering/toast.js';
import type { MapArtPageOpener } from './map-art-rows.js';

/**
 * The Map Art view, loaded at its first use
 * @returns Its opener
 */
export function createMapArtPageLoader(): MapArtPageOpener {
    const page = loadOnceKeeping(async () => import('./map-art-page.js'));
    const failed = toastLoadFailure('the map art');
    return {
        show: (app: App, wanted, onFail) => {
            page.use((loaded) => { if (wanted()) { loaded.showMapArtPage(app); } }, (error) => {
                failed(error);
                onFail();
            });
        },
        hide: () => { page.loaded()?.hideMapArtPage(); },
        searched: (app) => { page.loaded()?.followSearch(app); },
        layerMarks: async (app, show) => {
            const loaded = await page.load();
            return loaded.layerMarks(app, show);
        },
        openPicturesOf: (app, item) => { page.use((loaded) => { loaded.openMapArtOf(app, item); }, failed); },
    };
}
