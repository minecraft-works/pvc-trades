/**
 * Turns on the header's Collectables button once the shop data is in and
 * follows the address: `#collectables` shows the page (its code loaded on
 * demand, ADR-021), Back the trades. A failed load is told and tried again at
 * the next use. Lazy: loaded after the first data load (main.ts).
 *
 * @module collectables/collectables-page-loader
 */

import type { App } from '../app/app.js';
import { loadOnceKeeping } from '../app/load-once.js';
import { toastLoadFailure } from '../rendering/toast.js';

/** The page's address */
const PAGE_HASH = '#collectables';

const page = loadOnceKeeping(async () => import('./collectables-page.js'));
const failed = toastLoadFailure('the collectables');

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
    page.loaded()?.hideCollectablesPage();
}

/**
 * Show the page or the trades, as the address says
 * @param app - The app's handlers
 */
function follow(app: App): void {
    if (globalThis.location.hash !== PAGE_HASH) {
        pushed = false;
        page.loaded()?.hideCollectablesPage();
        return;
    }
    page.use((loaded) => {
        if (globalThis.location.hash === PAGE_HASH) { loaded.showCollectablesPage(app, leave); }
    }, failed);
}

/**
 * Turn on the Collectables button and follow the address
 * @param app - The app's handlers
 */
export function startCollectables(app: App): void {
    const button = document.querySelector<HTMLButtonElement>('#open-collectables');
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
