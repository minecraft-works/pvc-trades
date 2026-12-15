/**
 * Map art on the page once the history Worker's updates load (ADR-049): gives
 * the rows of map art their icon (map-art-marks.ts: a picture players sent
 * from the game opens large in the viewer, a map nobody sent is greyed), and
 * turns on the header's Map Art button, which opens
 * the Map Art page at `#map-art` through the opener it is given
 * (map-art-page-loader.ts loads the page on demand). Lazy, with the history
 * updates (app/history-lazy.ts).
 *
 * @module map-art/map-art-rows
 */

import type { App } from '../app/app.js';
import { loadMapArtLookup } from './map-art-client.js';
import { findMapArt } from './map-art-index.js';
import { mapArtMarks } from './map-art-marks.js';

/** Shows and hides the Map Art page, and opens an item's pictures in its viewer */
export interface MapArtPageOpener {
    /** Show the page, once its code is in, if it is still `wanted`; its ✕ and Esc call `leave` */
    readonly show: (app: App, request: { readonly leave: () => void; readonly wanted: () => boolean }) => void;
    /** Show the trades again (nothing to do while the page's code isn't in) */
    readonly hide: () => void;
    /** Show the pictures of what a trade gives in the viewer: their hashes in the item's order, and its name */
    readonly openPicturesOf: (app: App, item: { readonly hashes: readonly string[]; readonly name: string }) => void;
}

/** The page's address */
const PAGE_HASH = '#map-art';

/** The page's history entry is ours: leaving it goes back */
let pushed = false;

/**
 * Leave the page: back to the entry before it, or drop the fragment of an address that opened it
 * @param page - The page's opener
 */
function leave(page: MapArtPageOpener): void {
    if (pushed) {
        pushed = false;
        history.back();
        return;
    }
    const { pathname, search } = globalThis.location;
    history.replaceState(history.state, '', pathname + search);
    page.hide();
}

/**
 * Show the page or the trades, as the address says
 * @param app - The app's handlers
 * @param page - The page's opener
 */
function follow(app: App, page: MapArtPageOpener): void {
    if (globalThis.location.hash !== PAGE_HASH) {
        pushed = false;
        page.hide();
        return;
    }
    page.show(app, { leave: () => { leave(page); }, wanted: () => globalThis.location.hash === PAGE_HASH });
}

/**
 * Turn on the Map Art button and follow the address: `#map-art` shows the page, Back the trades
 * @param app - The app's handlers
 * @param page - The page's opener
 */
function enablePage(app: App, page: MapArtPageOpener): void {
    const button = document.querySelector<HTMLButtonElement>('#open-map-art');
    if (!button?.disabled) { return; }
    button.disabled = false;
    button.addEventListener('click', () => {
        if (globalThis.location.hash !== PAGE_HASH) {
            history.pushState(history.state, '', PAGE_HASH);
            pushed = true;
        }
        follow(app, page);
    });
    globalThis.addEventListener('hashchange', () => { follow(app, page); });
    follow(app, page);
}

/**
 * Turn on the Map Art page, then load the map art index once and give the
 * rows their map art icon: a picture to open, or greyed for a map (or a
 * bundle of maps a trade window showed) nobody sent
 * @param app - The app's handlers
 * @param baseUrl - The history Worker (`historyUrl`)
 * @param page - Opens the Map Art page and its viewer
 */
export async function startMapArtMarks(app: App, baseUrl: string, page: MapArtPageOpener): Promise<void> {
    enablePage(app, page);
    const lookup = await loadMapArtLookup(baseUrl);
    if (!lookup) { return; }
    mapArtMarks.has = (trade) => {
        const found = findMapArt(lookup, trade);
        if (found) { return found.pictures.some(hash => hash !== undefined); }
        return trade.resultItem.type === 'FILLED_MAP' ? false : undefined;
    };
    mapArtMarks.open = (tradeKey) => {
        const trade = app.dataLoader.getTradeByKey(tradeKey);
        if (!trade) { return; }
        const pictures = findMapArt(lookup, trade)?.pictures.filter(hash => hash !== undefined) ?? [];
        page.openPicturesOf(app, { hashes: pictures, name: trade.resultItem.name });
    };
    app.renderer.refreshRows();
}

