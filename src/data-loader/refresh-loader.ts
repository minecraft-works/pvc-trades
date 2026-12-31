/**
 * Refreshing the shop data after the initial load, loaded on demand
 * (ADR-021): every `dataRefreshMs` while the page is visible, at once after
 * the service worker's stored copy was shown, and when the data loader asks
 * (back online, tests). Unchanged data is not processed again; trades a
 * refresh adds are new (ADR-034).
 *
 * @module data-loader/refresh-loader
 */

import { DATA_REFRESH } from '../constants/thresholds.js';
import { createVisibilityPoller, type VisibilityPoller } from '../polling/visibility-poller.js';
import { getConfig } from '../stores/config-store.js';
import type { MarketPriceMap } from '../valuation/market-price.js';
import { showFreshness } from './freshness-view.js';
import type { MappingRule } from './mapping-rules.js';
import { fetchMarketPrices } from './market-prices-fetch.js';
import type { NewTradeKeys } from './new-trade-keys.js';
import { fetchShopPayload, reuseInFlight } from './refresh-fetch.js';
import type { InitialShopData } from './shop-fetch.js';
import type { ShopProcessor } from './shop-processor.js';
import type { ProcessedShopData } from './shop-worker-protocol.js';
import type { DataSource, StartupTracker } from './startup-tracker.js';

/** What the refresh works with: the data loader's state and the page */
export interface RefreshContext {
    /** Parses, processes and prices the shop data off the main thread (ADR-032) */
    readonly processPayload: ShopProcessor;
    /** Use processed data; returns the keys of the trades that were not shown before */
    readonly apply: (data: ProcessedShopData) => readonly string[];
    /** The new trades: 🆕 highlight and filter (ADR-034) */
    readonly newTrades: NewTradeKeys;
    /** Tells what the start of the visit waits for */
    readonly startup: StartupTracker;
    /** Search again, so the results show the new data */
    readonly search: () => void;
}

/** The initial load the refreshes continue from */
export interface InitialLoad extends InitialShopData<ProcessedShopData> {
    readonly rules: readonly MappingRule[];
    readonly historyPrices?: MarketPriceMap | undefined;
}

/** See {@link createDataRefresh} */
export interface DataRefresh {
    /**
     * Continue from the initial load: refresh on the interval, and at once after a stored copy
     * @param initial - What the initial load showed
     * @param updated - When that data was loaded or stored
     */
    readonly start: (initial: InitialLoad, updated: Readonly<Date>) => void;
    /** Refresh now; overlapping calls share one refresh. Resolves to the number of trades shown as new */
    readonly refresh: (signal?: Readonly<AbortSignal>) => Promise<number>;
    /** Keep refreshing while the page is hidden, every `ms`; undefined pauses refreshing while hidden */
    readonly setHiddenRefreshMs: (ms: number | undefined) => void;
}

/** What the last refresh left to compare the next one with */
interface RefreshState {
    readonly rules: readonly MappingRule[];
    /** Raw body of the last processed shop data, to skip refreshes that bring no changes */
    readonly lastPayload: string | undefined;
    /** Cache validator (ETag or Last-Modified) of the last processed shop data */
    readonly lastValidator: string | undefined;
    /** Whether the trades shown are current data, so trades a refresh adds are new (not just newer than a stored copy) */
    readonly currentShown: boolean;
    /** When the data shown was loaded or stored */
    readonly lastUpdated: Readonly<Date> | undefined;
    /** Latest 30-day smoothed market prices fetched from the history Worker */
    readonly historyPrices: MarketPriceMap | undefined;
}

/** What a refresh did: where the data now shown came from, whether it changed, and the state for the next one */
interface RefreshOutcome {
    readonly source: DataSource;
    readonly changed: boolean;
    readonly state: RefreshState;
}

/**
 * Note the time of data that a refresh loaded and show it: now for fresh
 * data; for the service worker's stored copy (the network failed) the time it was stored
 * @param state - State before the refresh
 * @param storedAt - When the stored copy was stored, undefined for fresh data
 * @param changes - What else the refresh changed
 * @returns The state after the refresh
 */
function loaded(state: RefreshState, storedAt: Readonly<Date> | undefined, changes: Partial<RefreshState>): RefreshState {
    const lastUpdated = storedAt ?? new Date();
    showFreshness(storedAt ? 'offline' : 'fresh', lastUpdated);
    return { ...state, ...changes, lastUpdated };
}

/**
 * Download the shop data and use it when it changed
 * @param context - The data loader's state and the page
 * @param state - What the last refresh left
 * @param signal - Aborts the download and processing
 * @returns What the refresh did
 */
async function fetchAndApply(context: RefreshContext, state: RefreshState, signal: Readonly<AbortSignal>): Promise<RefreshOutcome> {
    const failed = (): RefreshOutcome => {
        showFreshness('stale', state.lastUpdated);
        return { source: 'failed', changed: false, state };
    };
    try {
        const result = await fetchShopPayload({
            signal,
            url: getConfig().dataUrl,
            fetch: (input, init) => fetch(input, init),
            lastValidator: state.lastValidator,
            lastPayload: state.lastPayload,
        });
        if (result.kind === 'failed') {
            console.warn('Failed to refresh shop data:', result.status);
            return failed();
        }
        const source = result.storedAt ? 'stored' : 'fresh';
        if (result.kind === 'unchanged') {
            const next = loaded(state, result.storedAt, { lastValidator: result.validator, currentShown: state.currentShown || source === 'fresh' });
            return { source, changed: false, state: next };
        }

        const historyPrices = await fetchMarketPrices(getConfig().historyUrl, undefined, signal) ?? state.historyPrices;
        const processed = await context.processPayload(result.payload, state.rules, signal, historyPrices);
        if (processed.kind === 'invalid') {
            console.warn('Invalid shop data format');
            return failed();
        }
        const appeared = context.apply(processed.data);
        // Trades that appeared since the last refresh are new, unless what was shown was an old stored copy
        if (state.currentShown) { context.newTrades.addAppeared(appeared, Date.now()); }
        const next = loaded(state, result.storedAt, { lastPayload: result.payload, lastValidator: result.validator, currentShown: source === 'fresh', historyPrices });
        return { source, changed: true, state: next };
    } catch (error) {
        console.warn('Error refreshing shop data:', error);
        return failed();
    }
}

/**
 * Create the shop data refresh
 * @param context - The data loader's state and the page
 * @returns Start, refresh now, and the hidden page's interval
 */
export function createDataRefresh(context: RefreshContext): DataRefresh {
    let state: RefreshState = { rules: [], lastPayload: undefined, lastValidator: undefined, currentShown: false, lastUpdated: undefined, historyPrices: undefined };
    let poller: VisibilityPoller | undefined;

    /**
     * Refresh the shop data; trades it adds are marked new, and those that
     * appeared in this visit more than a day ago are new no longer.
     * @param signal - Aborts the refresh (the poller's, or a timeout when called directly)
     * @returns Number of trades shown as new
     */
    async function refreshOnce(signal: Readonly<AbortSignal> = AbortSignal.timeout(DATA_REFRESH.FETCH_TIMEOUT_MS)): Promise<number> {
        const outcome = await fetchAndApply(context, state, signal);
        state = outcome.state;
        context.startup.advance(outcome.source, false);
        // Every refresh (also an unchanged one) drops the expired; the results then render again
        const expired = context.newTrades.expire(Date.now());
        if (outcome.changed || expired) { context.search(); }
        return outcome.source === 'failed' ? 0 : context.newTrades.get().size;
    }

    /** Overlapping calls (poller, tests) share one refresh, so an older response never lands last */
    const refresh = reuseInFlight(refreshOnce);

    function start(initial: InitialLoad, updated: Readonly<Date>): void {
        state = { rules: initial.rules, lastPayload: initial.payload, lastValidator: initial.validator, currentShown: !initial.storedAt, lastUpdated: updated, historyPrices: initial.historyPrices };
        const intervalMs = getConfig().dataRefreshMs;
        poller?.stop();
        poller = intervalMs > 0
            ? createVisibilityPoller({ intervalMs, timeoutMs: DATA_REFRESH.FETCH_TIMEOUT_MS, run: async (signal) => { await refresh(signal); } })
            : undefined;
        poller?.start();
        if (initial.storedAt) { void refresh(); }
    }

    return {
        start,
        refresh,
        setHiddenRefreshMs: (ms) => { poller?.setHiddenIntervalMs(ms); },
    };
}