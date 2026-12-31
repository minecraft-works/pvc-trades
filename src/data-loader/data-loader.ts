/**
 * Data loading and trade state management. The refreshes that follow the
 * initial load are loaded on demand (refresh-loader.ts, ADR-021).
 *
 * Uses a factory pattern: call {@link createDataLoaderHandler} with
 * dependencies from the host module (main.ts) to get a handler object.
 *
 * Owns the canonical trade list, prices (the valuation's price tables),
 * deviation lookup, and new-trade highlight set.  Other modules access these
 * through the handler getters.
 *
 * @module data/data-loader
 */

import { html, type TemplateResult } from 'lit-html';

import * as g from '../guards.js';
import type { DeviationResult } from '../search/deviation.js';
import { createDeviationLookup } from '../search/index.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import { configStore, getConfig } from '../stores/config-store.js';
import { coreBlocksStore } from '../stores/core-blocks-store.js';
import { trendStore } from '../stores/trend-store.js';
import { rememberTradeKeys } from '../trade-key.js';
import type { Trade } from '../types.js';
import type { PriceTables } from '../valuation/valuation-model.js';
import { showFreshness } from './freshness-view.js';
import { loadAndStart } from './load-and-start.js';
import { type MappingRule, MappingRuleGuard } from './mapping-rules.js';
import { fetchMarketPrices } from './market-prices-fetch.js';
import { createNewTradeKeys, type NewTradeKeys } from './new-trade-keys.js';
import type { DataRefresh, InitialLoad, RefreshContext } from './refresh-loader.js';
import { fetchInitialShopData } from './shop-fetch.js';
import { createShopProcessor, type ShopProcessor } from './shop-processor.js';
import type { ProcessedShopData } from './shop-worker-protocol.js';
import { createStartupTracker } from './startup-tracker.js';
// ============================================================================
// Dependency & Handler interfaces
// ============================================================================

/**
 * Dependencies injected from the host module.
 *
 * Lazy callbacks (`showMessage`, `search`) reference
 * handlers created _after_ the data loader but _before_ `loadShops`
 * resumes from its first `await`.
 */
export interface DataLoaderDeps {
    /** Show a message in the trade table in place of its rows, under its column header: the renderer draws the table's frame for every state */
    showMessage: (message: Readonly<TemplateResult>) => void;
    /** Execute a full search (lazy: bound after searchHandler init) */
    search: () => void;
}

/**
 * Public API returned by the factory.
 */
export interface DataLoaderHandler {
    /** Initial load: fetch config, shop data, mapping rules */
    loadShops: () => Promise<void>;
    /** Refresh shop data from remote API */
    refreshShopData: () => Promise<number>;
    /** Return current trade list */
    getAllTrades: () => readonly Trade[];
    /** Look up a trade by its unique key */
    getTradeByKey: (key: string) => Trade | undefined;
    /** Return current deviation calculator function */
    getDeviation: () => (t: Trade) => DeviationResult | undefined;
    /**
     * Return the current price tables: pair prices, item values (undefined before load).
     * `restoreValuation()` turns them into exchange rates and values; only the exchange
     * rates dialog needs that, so it is done there rather than on every load
     */
    getPriceTables: () => PriceTables | undefined;
    /** The new trades: 🆕 highlight and filter (ADR-034) */
    readonly newTrades: NewTradeKeys;
    /**
     * Settles once the data shown is current: at once after a load with fresh data; after a load
     * with the service worker's stored copy, once the refresh that follows has settled (fresh data,
     * or offline). Waits for the initial load (after a Retry too)
     */
    whenFresh: () => Promise<void>;
    /** Keep refreshing while the page is hidden, every `ms`; undefined (the default) pauses refreshing while hidden */
    setHiddenRefreshMs: (ms: number | undefined) => void;
}

// ============================================================================
// Factory
// ============================================================================

/**
 * The trades shown and what is looked up from them
 * @returns Their getters, and `apply()` to use newly processed data
 */
function createTradeState() {
    let allTrades: readonly Trade[] = [];
    const tradesByKey = new Map<string, Trade>();
    let prices: PriceTables | undefined;
    let getDeviation = createDeviationLookup(undefined);
    return {
        /**
         * Use newly processed shop data: its trades, prices and the deviations the pipeline already calculated
         * @param data - Output of the shop data pipeline
         * @returns The keys of the trades that were not shown before
         */
        apply: (data: ProcessedShopData): readonly string[] => {
            const appeared = data.keys.filter(key => !tradesByKey.has(key));
            allTrades = data.trades;
            rememberTradeKeys(data.trades, data.keys);
            tradesByKey.clear();
            for (const [index, key] of data.keys.entries()) {
                const trade = data.trades[index];
                if (trade) { tradesByKey.set(key, trade); }
            }
            prices = data.prices;
            trendStore.setMarket(data.prices.pairPrices);
            getDeviation = createDeviationLookup(data);
            return appeared;
        },
        getAllTrades: (): readonly Trade[] => allTrades,
        getTradeByKey: (key: string) => tradesByKey.get(key),
        getDeviation: () => getDeviation,
        getPriceTables: () => prices,
    };
}

/**
 * Replace the results with a load error and a retry button
 * @param showMessage - Shows a message in the trade table, under its header
 * @param retry - Loads again, network first: the service worker's stored copy may be what failed
 */
function showLoadError(showMessage: DataLoaderDeps['showMessage'], retry: () => void): void {
    const retryLoad = (): void => {
        showMessage(html`<p>Loading…</p>`);
        retry();
    };
    showMessage(html`
        <div role="alert">
            <h2>Couldn't load shop data</h2>
            <p>Check your connection and try again.</p>
            <button type="button" class="retry-load-btn" @click=${retryLoad}>Retry</button>
        </div>
    `);
}

/**
 * Fetch everything the first render needs. Only the shop data waits for
 * the config (it has the data URL); the other files load alongside it.
 * @param cache - Cache mode of the shop data request (see {@link fetchInitialShopData})
 * @param processPayload - Processes the shop data
 * @returns Shop data and mapping rules (see {@link InitialLoad})
 */
async function fetchInitialData(cache: RequestCache, processPayload: ShopProcessor): Promise<InitialLoad> {
    const rulesRequest = fetch('trade_conversions.json').then(async (response): Promise<MappingRule[]> => {
        const rules = g.validate(g.array(MappingRuleGuard), response.ok ? await response.json() : undefined);
        if (!rules) { throw new Error('Invalid mapping rules format'); }
        return rules;
    });
    const configLoaded = configStore.load();
    const marketPricesRequest = configLoaded.then(() => fetchMarketPrices(getConfig().historyUrl));
    // The pipeline is given the core blocks and block conversions from their stores: processing waits
    // for them, or the prices and deals would depend on which file arrived first
    const inputsLoaded = Promise.all([rulesRequest, blockConversionsStore.load(), coreBlocksStore.load(), marketPricesRequest]);
    const process = async (payload: string): Promise<ProcessedShopData | undefined> => {
        await inputsLoaded;
        const processed = await processPayload(payload, await rulesRequest, undefined, await marketPricesRequest);
        return processed.kind === 'processed' ? processed.data : undefined;
    };
    const dataRequest = configLoaded.then(() => fetchInitialShopData({
        url: getConfig().dataUrl,
        fetch: (input, init) => fetch(input, init),
        cache,
        process,
    }));
    const [shops, rules, , historyPrices] = await Promise.all([dataRequest, rulesRequest, inputsLoaded, marketPricesRequest]);
    if (!shops) {
        throw new Error('Failed to load shop data');
    }
    return { ...shops, rules, historyPrices };
}

/**
 * The refresh code, loaded on demand (ADR-021)
 * @param context - What the refresh works with
 * @returns Loads it once and gives the refresh; a failed load is tried again at the next call. The first
 *   call with the initial load starts the refresh, once, as soon as a load succeeds (also a later one)
 */
function lazyRefresh(context: RefreshContext): (start?: readonly [InitialLoad, Readonly<Date>]) => Promise<DataRefresh> {
    return loadAndStart(
        async () => {
            const { createDataRefresh } = await import('./refresh-loader.js');
            return createDataRefresh(context);
        },
        (refresh, [initial, updated]) => { refresh.start(initial, updated); },
    );
}

/**
 * Create a data-loader handler with injected dependencies.
 *
 * Manages trade data, prices and the deviation calculator as internal closure
 * state; the refreshes load on demand, started alongside the initial load.
 * @param deps - Dependencies injected from the host module
 * @returns Handler object with trade access and lifecycle methods
 */
export function createDataLoaderHandler(deps: DataLoaderDeps): DataLoaderHandler {
    const { apply, ...trades } = createTradeState();
    const newTrades = createNewTradeKeys();
    /** Parses, processes and prices the shop data off the main thread (ADR-032) */
    const processPayload = createShopProcessor();
    /** Tells what the start of the visit waits for: current data (see {@link createStartupTracker}) */
    const startup = createStartupTracker();
    const loadRefresh = lazyRefresh({ processPayload, apply, newTrades, startup, search: () => { deps.search(); } });

    /**
     * Refresh shop data (see `DataRefresh.refresh`); when the refresh code can't load, the refresh failed
     * @param signal - Aborts the refresh
     * @returns Number of trades shown as new
     */
    async function refreshShopData(signal?: Readonly<AbortSignal>): Promise<number> {
        try {
            const refresh = await loadRefresh();
            return await refresh.refresh(signal);
        } catch (error) {
            console.warn('Error refreshing shop data:', error);
            startup.advance('failed', false);
            return 0;
        }
    }

    /**
     * Load everything and show the trades, or a load error with Retry
     * @param cache - Cache mode of the shop data request: `default` takes the service worker's stored copy at once
     */
    async function loadShops(cache: RequestCache = 'default'): Promise<void> {
        // Loads alongside the data, so the refreshes can start right after the first render
        loadRefresh().catch(() => { /* Tried again below */ });
        try {
            const initial = await fetchInitialData(cache, processPayload);
            apply(initial.data);
            // A stored copy is only shown until the refresh below brings current data
            startup.advance(initial.storedAt ? 'stored' : 'fresh', true);
            deps.search(); // Show all trades on load
            // The service worker's stored copy shows at once; a refresh then fetches the current data
            const updated = initial.storedAt ?? new Date();
            showFreshness('fresh', updated);
            // Starts the refreshes; if their code fails to load, the next refresh (back online, a test) starts them
            loadRefresh([initial, updated])
                .catch(async () => {
                    // No refresh code: a stored copy's refresh fails, so what waits for current data goes on
                    if (initial.storedAt) { await refreshShopData(); }
                });
            // Back online: refresh at once rather than at the next interval (and load the refresh if it failed to)
            globalThis.addEventListener('online', () => { void refreshShopData(); });
            // Expose refreshShopData for E2E tests (dev server and `--mode e2e` builds, not production)
            if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
                globalThis.refreshShopData = refreshShopData;
            }
        } catch (error) {
            console.error('Failed to load shop data:', error);
            showLoadError(deps.showMessage, () => { void loadShops('no-cache'); });
        }
    }

    return {
        ...trades,
        loadShops,
        refreshShopData,
        newTrades,
        whenFresh: () => startup.whenFresh(),
        // Before the first load there is no poller yet; the alerts set this again on every check, also after that load
        setHiddenRefreshMs: (ms) => {
            loadRefresh().then((refresh) => { refresh.setHiddenRefreshMs(ms); }).catch(() => { /* Not loaded: no poller to set */ });
        },
    };
}