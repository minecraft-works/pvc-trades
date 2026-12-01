/**
 * The price trend arrows in the trade rows (ADR-029). The fetch, parsing and
 * update schedule (history/trends-client.ts) load on demand after the first
 * data load, when a history Worker is configured; rows show arrows once it
 * has answered, are rendered again with each new snapshot's trends, and lose
 * them when they get too old.
 *
 * @module app/price-trends
 */

import { configStore } from '../stores/config-store.js';
import { trendStore } from '../stores/trend-store.js';
import type { App } from './app.js';

/**
 * Create the trend starter, to call after each data load
 * @param app - The app's handlers
 * @returns Starts the trend updates once (a failed chunk load is retried on the next call)
 */
export function createPriceTrends(app: App): () => void {
    let started = false;

    return () => {
        const { historyUrl } = configStore.get();
        if (started || historyUrl === undefined) { return; }
        started = true;
        import('../history/trends-client.js')
            .then(({ startTrendUpdates }) => startTrendUpdates({
                baseUrl: historyUrl,
                onChange: (update) => {
                    const wasEmpty = trendStore.isEmpty;
                    trendStore.set(update?.trends ?? new Map(), update?.to);
                    if (!wasEmpty || !trendStore.isEmpty) { app.renderer.refreshRows(); }
                },
            }))
            .catch(() => { started = false; });
    };
}