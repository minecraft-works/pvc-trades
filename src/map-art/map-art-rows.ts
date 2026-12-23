/**
 * Map art on the page once the history Worker's updates load (ADR-049): gives
 * the rows of map art their icon (map-art-marks.ts: a picture players sent
 * from the game opens large in the viewer, a map nobody sent is greyed), and
 * enables the Map Art view's tab (ADR-058), which shows the view through the
 * opener it is given (map-art-page-loader.ts loads it on demand) and counts
 * the pictures the search's trades sell. Lazy, with the history updates
 * (app/history-lazy.ts).
 *
 * @module map-art/map-art-rows
 */

import type { App } from '../app/app.js';
import { readGallerySearch } from '../app/gallery-search.js';
import type { PlacedMark } from '../map/result-shops.js';
import { searchScopeStore } from '../stores/index.js';
import { createShownCheck, type ViewShow } from '../views/gallery-filter.js';
import { type LoadedIndex, loadMapArtIndexAndLookup, whenMapArtIndexLoads } from './map-art-client.js';
import { buildGallery, findMapArt, pictureEntry } from './map-art-index.js';
import { mapArtMarks } from './map-art-marks.js';
import { createSellsCheck } from './map-art-sales.js';

/** Shows and hides the Map Art view, and opens an item's pictures in its viewer */
export interface MapArtPageOpener {
    /** Show the view, once its code is in, if it is still `wanted`; `failed` when its code can't be had */
    readonly show: (app: App, wanted: () => boolean, failed: () => void) => void;
    /** Show the trades again (nothing to do while the view's code isn't in) */
    readonly hide: () => void;
    /** The search ran again while the view shows: its pictures follow it */
    readonly searched: (app: App) => void;
    /** The Map view's Art layer for the search: its pictures in the search's shops, where they hang, or both (the view's code loads for it) */
    readonly layerMarks: (app: App, show: ViewShow) => Promise<readonly PlacedMark[]>;
    /** Show the pictures of what a trade gives in the viewer: their hashes in the item's order, and its name */
    readonly openPicturesOf: (app: App, item: { readonly hashes: readonly string[]; readonly name: string }) => void;
    /** Keep the viewer's history entries from now on, and open the viewer the entry shown now names (a reload on it) */
    readonly resume: (app: App) => void;
}

/**
 * Enable the Map Art view's tab
 * @param app - The app's handlers
 * @param page - The view's opener
 */
function enablePage(app: App, page: MapArtPageOpener): void {
    app.views.enable('map-art', {
        show: () => { page.show(app, () => app.views.current() === 'map-art', () => { app.views.fallBack('map-art'); }); },
        hide: () => { page.hide(); },
        searched: () => { page.searched(app); },
        mapLayer: { noun: ['picture', 'pictures'], marks: async show => page.layerMarks(app, show) },
    });
}

/**
 * Enable the Map Art view, then load the map art index and give the rows
 * their map art icon ({@link markRows}); an index that can't be had now
 * marks them once a later load succeeds. The tab counts the
 * photos the view shows at first ("All"): those the search's trades
 * sell and those the Buying field names (a wall of maps is one photo)
 * @param app - The app's handlers
 * @param baseUrl - The history Worker (`historyUrl`)
 * @param page - Opens the Map Art view and its viewer
 */
export async function startMapArtMarks(app: App, baseUrl: string, page: MapArtPageOpener): Promise<void> {
    enablePage(app, page);
    page.resume(app);
    const loaded = await loadMapArtIndexAndLookup(baseUrl);
    if (loaded) {
        markRows(app, page, loaded);
        return;
    }
    // Not to be had now: the rows get their icons when a later load succeeds (the view's Try again, or back online)
    const tryWhenOnline = (): void => {
        globalThis.addEventListener('online', () => {
            void loadMapArtIndexAndLookup(baseUrl).then((again) => { if (!again) { tryWhenOnline(); } });
        }, { once: true });
    };
    tryWhenOnline();
    markRows(app, page, await whenMapArtIndexLoads(baseUrl));
}

/**
 * Give the rows their map art icon: a picture to open, or greyed for a map
 * (or a bundle of maps a trade window showed) nobody sent; and count the
 * Map Art tab's photos
 * @param app - The app's handlers
 * @param page - Opens the Map Art view and its viewer
 * @param loaded - The map art index and its lookup
 */
function markRows(app: App, page: MapArtPageOpener, loaded: LoadedIndex): void {
    const { index, lookup } = loaded;
    app.views.setCounter('map-art', (trades) => {
        const isShown = createShownCheck('all', readGallerySearch());
        return buildGallery(index, trades, lookup).filter(picture => isShown(pictureEntry(picture))).length;
    });
    mapArtMarks.has = (trade) => {
        const found = findMapArt(lookup, trade);
        if (found) { return found.pictures.some(hash => hash !== undefined); }
        return trade.resultItem.type === 'FILLED_MAP' ? false : undefined;
    };
    mapArtMarks.sells = createSellsCheck(lookup, index);
    mapArtMarks.open = (tradeKey) => {
        const trade = app.dataLoader.getTradeByKey(tradeKey);
        if (!trade) { return; }
        const pictures = findMapArt(lookup, trade)?.pictures.filter(hash => hash !== undefined) ?? [];
        page.openPicturesOf(app, { hashes: pictures, name: trade.resultItem.name });
    };
    app.renderer.refreshRows();
    // A picture filter from the address found nothing until now
    if (searchScopeStore.get().picture) { app.search.search(); }
}
