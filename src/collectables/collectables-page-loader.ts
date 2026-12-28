/**
 * Enables the Collectables view's tab once the shop data is in (ADR-058): its
 * tab shows the view (its code loaded on demand, ADR-021) and counts what the
 * view shows at first ("All"): the collectables the search's trades
 * sell (or take), and those its Buying side names. A
 * failed load is told and tried again at the next use. It gives the Map view
 * its Collectables layer, loading the view's code for it. Lazy: loaded after
 * the first data load (main.ts).
 *
 * @module collectables/collectables-page-loader
 */

import type { App } from '../app/app.js';
import { readGallerySearch } from '../app/gallery-search.js';
import { isHiddenTrade } from '../app/hidden-shops-setup.js';
import { loadOnceKeeping } from '../app/load-once.js';
import type { SeenCollectable } from '../contracts/collectables.js';
import { SERVER_ITEM_RULES } from '../contracts/server-items.js';
import { toastLoadFailure } from '../rendering/toast.js';
import type { Item, Trade } from '../types.js';
import { type Collectable, findCollectables } from './collectable-items.js';
import { loadRestore, seenSoFar } from './collectable-sources-loader.js';
import { inShopsOf, showCollectables } from './collectables-page-state.js';

const page = loadOnceKeeping(async () => import('./collectables-page.js'));
const failed = toastLoadFailure('the collectables');

/** Every collectable, found again only when the shop data or what the game mods saw changes */
interface Catalogue {
    readonly trades: readonly Trade[];
    readonly seen: readonly SeenCollectable[];
    readonly items: readonly Collectable[];
}

/**
 * Count the collectables the view would show for the search's trades: what
 * the game mods saw counts once the view has loaded it (the count asks the
 * history Worker for nothing)
 * @param app - The app's handlers
 * @param restore - Undoes the mapping rules
 * @returns The tab's counter
 */
function createCounter(app: App, restore: (item: Item) => Item): (trades: readonly Trade[]) => number {
    let catalogue: Catalogue | undefined;
    return (trades) => {
        const allTrades = app.dataLoader.getAllTrades();
        const seen = seenSoFar();
        if (catalogue?.trades !== allTrades || catalogue.seen !== seen) {
            const items = findCollectables(allTrades.filter(trade => !isHiddenTrade(trade)), { restore, seen, known: SERVER_ITEM_RULES.RARE_TYPES });
            catalogue = { seen, items, trades: allTrades };
        }
        return showCollectables(catalogue.items, inShopsOf(findCollectables(trades, { restore })), 'all', readGallerySearch()).length;
    };
}

/**
 * Enable the Collectables tab, and count the collectables in the search once their sources are in
 * @param app - The app's handlers
 */
export function startCollectables(app: App): void {
    app.views.enable('collectables', {
        show: () => {
            page.use((loaded) => {
                if (app.views.current() === 'collectables') { loaded.showCollectablesPage(app); }
            }, (error) => {
                failed(error);
                app.views.fallBack('collectables');
            });
        },
        hide: () => { page.loaded()?.hideCollectablesPage(); },
        searched: () => { page.loaded()?.followSearch(app); },
        mapLayer: {
            noun: ['collectable', 'collectables'],
            marks: async (show) => {
                const loaded = await page.load();
                return loaded.layerMarks(app, show);
            },
        },
    });
    void loadRestore().then((restore) => {
        app.views.setCounter('collectables', createCounter(app, restore));
    });
}
