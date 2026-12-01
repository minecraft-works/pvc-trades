/**
 * The price trend arrows in the trade rows (ADR-029). The fetch and parsing
 * code (history/trends-client.ts) loads on demand after the first data load,
 * when a history Worker is configured; rows show arrows once it has answered.
 *
 * @module app/price-trends
 */

import { PRICE_TRENDS } from '../constants.js';
import { configStore } from '../stores/config-store.js';
import { trendStore } from '../stores/trend-store.js';
import type { App } from './app.js';
import { loadOnce } from './load-once.js';

/**
 * Create the trend refresher, to call after each data load that brought new data
 * @param app - The app's handlers
 * @returns Fetches the trends when there are none yet or they are older than
 *          {@link PRICE_TRENDS.REFRESH_MS}; failures leave the rows without arrows
 */
export function createPriceTrends(app: App): () => void {
    const load = loadOnce(() => import('../history/trends-client.js'));
    let requestedAt = Number.NEGATIVE_INFINITY;

    return () => {
        const { historyUrl } = configStore.get();
        const now = Date.now();
        if (historyUrl === undefined || now - requestedAt < PRICE_TRENDS.REFRESH_MS) { return; }
        requestedAt = now;
        load()
            .then(({ fetchTrends }) => fetchTrends(historyUrl))
            .then((trends) => {
                if (!trends || (trends.size === 0 && trendStore.isEmpty)) { return; }
                trendStore.set(trends);
                app.renderer.refreshRows();
            })
            .catch(() => { /* No arrows until the next try */ });
    };
}
