/**
 * The history Worker's live updates: the price trend arrows in the trade rows
 * (ADR-029) and the new trades (ADR-034). The fetches, parsing and update
 * schedule (app/history-lazy.ts) load on demand after the first data load,
 * when a history Worker is configured. Rows show arrows once `/trends` has
 * answered and the server's new trades once `/new-trades` has; both follow
 * each hourly snapshot. Without a Worker, or while `/new-trades` fails, the
 * new trades are the browser's own comparison (data-loader/new-trade-keys.ts).
 *
 * @module app/history-updates
 */

import { configStore } from '../stores/config-store.js';
import { trendStore } from '../stores/trend-store.js';
import type { App } from './app.js';

/**
 * Create the history updates starter, to call after each data load
 * @param app - The app's handlers
 * @returns Starts the updates once (a failed chunk load is retried on the next call)
 */
export function createHistoryUpdates(app: App): () => void {
    let started = false;

    return () => {
        const { historyUrl } = configStore.get();
        if (started || historyUrl === undefined) { return; }
        started = true;
        import('./history-lazy.js')
            .then(({ startTrendUpdates, startNewTradeUpdates }) => {
                startTrendUpdates({
                    baseUrl: historyUrl,
                    onChange: (update) => {
                        const wasEmpty = trendStore.isEmpty;
                        trendStore.set(update?.trends ?? new Map(), update?.to);
                        if (!wasEmpty || !trendStore.isEmpty) { app.renderer.refreshRows(); }
                    },
                });
                startNewTradeUpdates({
                    baseUrl: historyUrl,
                    onChange: (update) => {
                        // The rows, the "New" filter and the dashboard read the set: render them again when it changed
                        if (!app.dataLoader.newTrades.setServer(update)) { return; }
                        app.search.search();
                        app.dashboardUI.update();
                    },
                });
            })
            .catch(() => { started = false; });
    };
}
