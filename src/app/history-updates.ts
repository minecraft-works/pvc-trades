/**
 * The history Worker's live updates: the price trend arrows in the trade rows
 * and the price change filter (ADR-029, ADR-023), and the new trades (ADR-034). The fetches, parsing and update
 * schedule (app/history-lazy.ts) load on demand after the first data load,
 * when a history Worker is configured. Rows show arrows once `/trends` has
 * answered and the server's new trades once `/new-trades` has; both follow
 * each hourly snapshot. Without a Worker, or while `/new-trades` fails, only
 * the trades that appeared during the visit are new (data-loader/new-trade-keys.ts).
 * Rows of map art with pictures players sent from the game get a details
 * button once `/map-art` has answered (ADR-049, map-art/map-art-marks.ts).
 *
 * @module app/history-updates
 */

import { configStore } from '../stores/config-store.js';
import { searchScopeStore } from '../stores/search-scope-store.js';
import { NO_TRENDS, trendStore } from '../stores/trend-store.js';
import type { App } from './app.js';

/**
 * Create the history updates starter, to call after each data load
 * @param app - The app's handlers
 * @returns Starts the updates once (a failed chunk load is retried on the next call)
 */
export function createHistoryUpdates(app: App): () => void {
    let started = false;

    // The first failed or empty answer ends the price change filter's "loading" state
    const settle = (): void => {
        if (trendStore.settled) { return; }
        trendStore.markSettled();
        if (searchScopeStore.get().priceChange) { app.search.search(); }
    };

    return () => {
        const { historyUrl } = configStore.get();
        if (started || historyUrl === undefined) { return; }
        started = true;
        import('./history-lazy.js')
            .then(({ startTrendUpdates, startNewTradeUpdates, startMapArtMarks, createMapArtPageLoader }) => {
                startTrendUpdates({
                    baseUrl: historyUrl,
                    onChange: (update) => {
                        const wasEmpty = trendStore.isEmpty;
                        trendStore.set(update?.trends ?? NO_TRENDS, update?.to, update?.since);
                        // An open Price change menu counts per window and greys out the windows the history is too young for
                        app.quickSearch.getAutocomplete('want').refresh();
                        app.quickSearch.getAutocomplete('give').refresh();
                        // The price change filter chooses the rows by their trends; otherwise only the arrows change
                        if (searchScopeStore.get().priceChange) {
                            app.search.search();
                        } else if (!wasEmpty || !trendStore.isEmpty) {
                            app.renderer.refreshRows();
                        }
                    },
                    onMiss: settle,
                });
                startNewTradeUpdates({
                    baseUrl: historyUrl,
                    onChange: (update) => {
                        // The rows and the "New" filter read the set: render them again when it changed
                        if (app.dataLoader.newTrades.setServer(update)) { app.search.search(); }
                    },
                });
                // The Map Art gallery, and a details button on rows of map art with pictures: once per page, the pictures change rarely
                void startMapArtMarks(app, historyUrl, createMapArtPageLoader());
            })
            .catch(() => {
                started = false;
                settle();
            });
    };
}
