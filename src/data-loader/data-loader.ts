/**
 * Data loading, refresh, and trade state management.
 *
 * Uses a factory pattern: call {@link createDataLoaderHandler} with
 * dependencies from the host module (main.ts) to get a handler object.
 *
 * Owns the canonical trade list, mapping rules, prices (valuation), deviation
 * calculator, and new-trade highlight set.  Other modules access these
 * through the handler getters.
 *
 * @module data/data-loader
 */

import { html } from 'lit-html';
import { z } from 'zod/mini';

import { DATA_REFRESH, SHOP_WORKER } from '../constants.js';
import { createVisibilityPoller, type VisibilityPoller } from '../polling/visibility-poller.js';
import { replaceContent } from '../rendering/render.js';
import { createDeviationCalculator } from '../search/index.js';
import { getConfig, loadBaseItems, loadConfig, loadFixedRatios } from '../stores/index.js';
import { rememberTradeKeys } from '../trade-key.js';
import type {
    DeviationResult,
    MappingRule,
    Trade,
} from '../types.js';
import { MappingRuleSchema } from '../types.js';
import { restoreValuation, type Valuation } from '../valuation/valuation-model.js';
import { formatDataTime, type FreshnessState, freshnessText } from './data-source.js';
import { fetchInitialShopData, fetchShopPayload, type InitialShopData, reuseInFlight } from './shop-fetch.js';
import { createShopProcessor } from './shop-processor.js';
import type { ProcessedShopData } from './shop-worker-protocol.js';
import { createStartupTracker, type DataSource } from './startup-tracker.js';

// ============================================================================
// Dependency & Handler interfaces
// ============================================================================

/**
 * Dependencies injected from the host module.
 *
 * Lazy callbacks (`renderHeader`, `search`, `showDashboard`, `saveSnapshot`) reference
 * handlers created _after_ the data loader but _before_ `loadShops`
 * resumes from its first `await`.
 */
export interface DataLoaderDeps {
    /** Get a DOM element by id (throws if missing) */
    getElement: <T extends HTMLElement = HTMLElement>(id: string) => T;
    /** Render table header (lazy: bound after renderer init) */
    renderHeader: () => void;
    /** Execute a full search (lazy: bound after searchHandler init) */
    search: () => void;
    /**
     * Show the daily-deals dashboard (lazy: bound after dashboardUI init)
     * @param options - What else to do
     * @param options.saveSnapshot - Also save the trades as a baseline for later visits
     * @returns Keys of trades that are new since the previous visit
     */
    showDashboard: (options: { readonly saveSnapshot: boolean }) => readonly string[];
    /** Save the trades as a baseline for later visits, when one is due (lazy, like showDashboard) */
    saveSnapshot: () => void;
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
    /** Return current prices: pair prices, exchange rates, item values (undefined before load) */
    getValuation: () => Valuation | undefined;
    /** Return set of new trade keys for highlighting */
    getNewTradeKeys: () => ReadonlySet<string>;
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
 * Create a data-loader handler with injected dependencies.
 *
 * Manages trade data, prices, deviation calculator, and refresh
 * interval as internal closure state.
 * @param deps - Dependencies injected from the host module
 * @returns Handler object with trade access and lifecycle methods
 */
export function createDataLoaderHandler(deps: DataLoaderDeps): DataLoaderHandler {
    let allTrades: readonly Trade[] = [];
    const tradesByKey = new Map<string, Trade>();
    let mappingRules: MappingRule[] = [];
    let valuation: Valuation | undefined;
    let getDeviation = createDeviationCalculator(valuation);
    const newTradeKeys = new Set<string>();
    let refreshPoller: VisibilityPoller | undefined;
    let lastUpdated: Readonly<Date> | undefined;
    /** Raw body of the last processed shop data, to skip refreshes that bring no changes */
    let lastPayload: string | undefined;
    /** Cache validator (ETag or Last-Modified) of the last processed shop data */
    let lastValidator: string | undefined;
    /** Parses, processes and prices the shop data off the main thread (ADR-032) */
    const processPayload = createShopProcessor();
    /** Holds back the dashboard and its snapshot while a stored copy is shown */
    const startup = createStartupTracker();

    /**
     * Do what the start of the visit still waits for (see {@link createStartupTracker})
     * @param source - Where the data now shown came from
     * @param initial - True for the initial load
     * @returns Whether trades were marked new, so the results need a new search
     */
    function advanceStartup(source: DataSource, initial: boolean): boolean {
        const step = startup.advance(source, initial);
        let marked = false;
        if (step.showDashboard) {
            // Compare with the previous visit; those trades count as new for the 🆕 filter
            for (const key of deps.showDashboard({ saveSnapshot: step.saveSnapshot })) {
                newTradeKeys.add(key);
                marked = true;
            }
        } else if (step.saveSnapshot) {
            deps.saveSnapshot();
        }
        return marked;
    }

    /**
     * Use newly processed shop data: its trades, prices and the deviations
     * the pipeline already calculated
     * @param data - Output of the shop data pipeline
     */
    function applyData(data: ProcessedShopData): void {
        allTrades = data.trades;
        rememberTradeKeys(data.trades, data.keys);
        tradesByKey.clear();
        for (const [index, key] of data.keys.entries()) {
            const trade = data.trades[index];
            if (trade) { tradesByKey.set(key, trade); }
        }
        valuation = restoreValuation(data.prices);
        getDeviation = createDeviationCalculator(valuation, data);
    }

    /**
     * Show when the shop data was last updated, whether the latest refresh
     * failed, or that the service worker's stored copy is shown while offline
     * @param state - Fresh, refresh failed (older data shown), or offline
     */
    function showFreshness(state: FreshnessState): void {
        const element = document.querySelector('#data-freshness');
        if (!element || !lastUpdated) { return; }
        element.textContent = freshnessText(state, formatDataTime(lastUpdated, Date.now()));
        element.classList.toggle('stale', state === 'stale');
        element.classList.toggle('offline', state === 'offline');
    }

    /**
     * Note the time of data that a refresh loaded and show it: now for fresh
     * data; for the service worker's stored copy (the network failed) the time it was stored
     * @param storedAt - When the stored copy was stored, undefined for fresh data
     */
    function markLoaded(storedAt: Readonly<Date> | undefined): void {
        lastUpdated = storedAt ?? new Date();
        showFreshness(storedAt ? 'offline' : 'fresh');
    }

    /**
     * Download the shop data and use it when it changed
     * @param signal - Aborts the download and processing
     * @returns Where the data now shown came from, and whether it changed
     */
    async function fetchAndApply(signal: Readonly<AbortSignal>): Promise<{ source: DataSource; changed: boolean }> {
        const failed = { source: 'failed', changed: false } as const;
        try {
            const result = await fetchShopPayload({
                url: getConfig().dataUrl,
                fetch: (input, init) => fetch(input, init),
                signal,
                lastValidator,
                lastPayload,
            });

            if (result.kind === 'failed') {
                console.warn('Failed to refresh shop data:', result.status);
                showFreshness('stale');
                return failed;
            }
            const source = result.storedAt ? 'stored' : 'fresh';
            if (result.kind === 'unchanged') {
                lastValidator = result.validator;
                markLoaded(result.storedAt);
                return { source, changed: false };
            }

            const processed = await processPayload(result.payload, mappingRules, signal);
            if (processed.kind === 'invalid') {
                console.warn('Invalid shop data format');
                showFreshness('stale');
                return failed;
            }

            lastPayload = result.payload;
            lastValidator = result.validator;

            // Track existing trade keys before using the new data
            const existingTradeKeys = new Set(tradesByKey.keys());

            applyData(processed.data);

            // Identify new trades and add them to the highlight set
            for (const key of processed.data.keys) {
                if (!existingTradeKeys.has(key)) {
                    newTradeKeys.add(key);
                }
            }
            markLoaded(result.storedAt);
            return { source, changed: true };
        } catch (error) {
            console.warn('Error refreshing shop data:', error);
            showFreshness('stale');
            return failed;
        }
    }

    /**
     * Refresh shop data from remote API.
     * Returns the number of new trades detected and marks them for highlighting.
     * @param signal - Aborts the refresh (the poller's, or a timeout when called directly)
     * @returns Number of new trades detected since the last load
     */
    async function refreshOnce(signal: AbortSignal = AbortSignal.timeout(DATA_REFRESH.FETCH_TIMEOUT_MS)): Promise<number> {
        const { source, changed } = await fetchAndApply(signal);
        const marked = advanceStartup(source, false);
        // Refresh the search results
        if (changed || marked) { deps.search(); }
        if (source === 'failed') { return 0; }

        const newTradeCount = newTradeKeys.size;
        if (changed && newTradeCount > 0) {
            console.log(`Shop data refreshed: ${newTradeCount} new trades`);
        }
        return newTradeCount;
    }

    /** Overlapping calls (poller, tests) share one refresh, so an older response never lands last */
    const refreshShopData = reuseInFlight(refreshOnce);

    /** Replace the results with a load error and a retry button */
    function showLoadError(): void {
        const results = deps.getElement('results');
        const retryLoad = (): void => {
            replaceContent(results, html`<div class="no-results" role="row"><p role="gridcell">Loading…</p></div>`);
            // Network first: the service worker's stored copy may be what failed
            void loadShops('no-cache');
        };
        // A message inside the trade grid is a row with one cell
        replaceContent(results, html`
            <div class="no-results" role="row"><div role="gridcell"><div role="alert">
                <h2>Couldn't load shop data</h2>
                <p>Check your connection and try again.</p>
                <button type="button" class="retry-load-btn" @click=${retryLoad}>Retry</button>
            </div></div></div>
        `);
    }

    /**
     * Fetch everything the first render needs. Only the shop data waits for
     * the config (it has the data URL); the other files load alongside it.
     * @param cache - Cache mode of the shop data request (see {@link fetchInitialShopData})
     * @returns Shop data (see {@link InitialShopData}) and mapping rules
     */
    async function fetchInitialData(cache: RequestCache): Promise<InitialShopData<ProcessedShopData> & { rules: MappingRule[] }> {
        const rulesRequest = fetch('trade_conversions.json').then(async (response): Promise<MappingRule[]> => {
            const parsed = z.array(MappingRuleSchema).safeParse(response.ok ? await response.json() : undefined);
            if (!parsed.success) { throw new Error('Invalid mapping rules format'); }
            return parsed.data;
        });
        const process = async (payload: string): Promise<ProcessedShopData | undefined> => {
            const processed = await processPayload(payload, await rulesRequest, AbortSignal.timeout(SHOP_WORKER.FIRST_LOAD_TIMEOUT_MS));
            return processed.kind === 'processed' ? processed.data : undefined;
        };
        const dataRequest = loadConfig().then(() => fetchInitialShopData({
            url: getConfig().dataUrl,
            fetch: (input, init) => fetch(input, init),
            cache,
            process,
        }));
        const [shops, rules] = await Promise.all([dataRequest, rulesRequest, loadFixedRatios(), loadBaseItems()]);
        if (!shops) {
            throw new Error('Failed to load shop data');
        }
        return { ...shops, rules };
    }

    /** Refresh in the background while the page is visible, without overlapping refreshes */
    function startRefreshing(): void {
        const intervalMs = getConfig().dataRefreshMs;
        refreshPoller?.stop();
        refreshPoller = undefined;
        if (intervalMs > 0) {
            refreshPoller = createVisibilityPoller({
                intervalMs,
                timeoutMs: DATA_REFRESH.FETCH_TIMEOUT_MS,
                run: async (signal) => { await refreshShopData(signal); },
            });
            refreshPoller.start();
        }
    }

    /**
     * Load everything and show the trades, or a load error with Retry
     * @param cache - Cache mode of the shop data request: `default` takes the service worker's stored copy at once
     */
    async function loadShops(cache: RequestCache = 'default'): Promise<void> {
        try {
            const initial = await fetchInitialData(cache);
            lastPayload = initial.payload;
            lastValidator = initial.validator;
            mappingRules = initial.rules;
            applyData(initial.data);

            deps.renderHeader();

            // A stored copy waits for the refresh below: the dashboard compares current data with the previous visit
            advanceStartup(initial.storedAt ? 'stored' : 'fresh', true);

            deps.search(); // Show all trades on load

            // The service worker's stored copy shows at once; a refresh then fetches the current data
            lastUpdated = initial.storedAt ?? new Date();
            showFreshness('fresh');

            startRefreshing();
            if (initial.storedAt) { void refreshShopData(); }
            // Back online: refresh at once rather than at the next interval
            globalThis.addEventListener('online', () => { void refreshShopData(); });

            // Expose refreshShopData for E2E tests (dev server and `--mode e2e` builds, not production)
            if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
                globalThis.refreshShopData = refreshShopData;
            }
        } catch (error) {
            console.error('Failed to load shop data:', error);
            showLoadError();
        }
    }

    return {
        loadShops,
        refreshShopData,
        getAllTrades: (): readonly Trade[] => allTrades,
        getTradeByKey: (key) => tradesByKey.get(key),
        getDeviation: () => getDeviation,
        getValuation: () => valuation,
        getNewTradeKeys: (): ReadonlySet<string> => newTradeKeys,
        whenFresh: () => startup.whenFresh(),
        // Before the first load there is no poller yet; the alerts set this again on every check, also after that load
        setHiddenRefreshMs: (ms) => { refreshPoller?.setHiddenIntervalMs(ms); },
    };
}
