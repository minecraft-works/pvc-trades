/**
 * Map art on the page once the history Worker's updates load (ADR-049): gives
 * the rows of map art their icon (map-art-marks.ts: a picture players sent
 * from the game opens large in the viewer, a map nobody sent is greyed), and
 * turns on the header's Map Art button, which opens
 * the Map Art page at `#map-art` (map-art-page.ts, loaded on demand). Lazy,
 * with the history updates (app/history-lazy.ts).
 *
 * @module map-art/map-art-rows
 */

import type { App } from '../app/app.js';
import { toastLoadFailure } from '../rendering/toast.js';
import { loadMapArtLookup } from './map-art-client.js';
import { findMapArt } from './map-art-index.js';
import { mapArtMarks } from './map-art-marks.js';
import type * as MapArtPage from './map-art-page.js';

/** The page's address */
const PAGE_HASH = '#map-art';

/** The page's code, once loaded */
let page: typeof MapArtPage | undefined;

/** The page's history entry is ours: leaving it goes back */
let pushed = false;

/**
 * Leave the page: back to the entry before it, or drop the fragment of an address that opened it
 */
function leave(): void {
    if (pushed) {
        pushed = false;
        history.back();
        return;
    }
    const { pathname, search } = globalThis.location;
    history.replaceState(history.state, '', pathname + search);
    page?.hideMapArtPage();
}

/**
 * Show the page or the trades, as the address says
 * @param app - The app's handlers
 */
function follow(app: App): void {
    if (globalThis.location.hash !== PAGE_HASH) {
        pushed = false;
        page?.hideMapArtPage();
        return;
    }
    import('./map-art-page.js').then((loaded) => {
        page = loaded;
        if (globalThis.location.hash === PAGE_HASH) { loaded.showMapArtPage(app, leave); }
    }).catch(toastLoadFailure('the map art'));
}

/**
 * Turn on the Map Art button and follow the address: `#map-art` shows the page, Back the trades
 * @param app - The app's handlers
 */
function enablePage(app: App): void {
    const button = document.querySelector<HTMLButtonElement>('#open-map-art');
    if (!button?.disabled) { return; }
    button.disabled = false;
    button.addEventListener('click', () => {
        if (globalThis.location.hash !== PAGE_HASH) {
            history.pushState(history.state, '', PAGE_HASH);
            pushed = true;
        }
        follow(app);
    });
    globalThis.addEventListener('hashchange', () => { follow(app); });
    follow(app);
}

/**
 * Turn on the Map Art page, then load the map art index once and give the
 * rows their map art icon: a picture to open, or greyed for a map (or a
 * bundle of maps a trade window showed) nobody sent
 * @param app - The app's handlers
 * @param baseUrl - The history Worker (`historyUrl`)
 */
export async function startMapArtMarks(app: App, baseUrl: string): Promise<void> {
    enablePage(app);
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
        import('./map-art-page.js').then((loaded) => {
            page = loaded;
            loaded.openMapArtOf(app, { hashes: pictures, name: trade.resultItem.name });
        }).catch(toastLoadFailure('the map art'));
    };
    app.renderer.refreshRows();
}
