/**
 * Trade chains of the current shop data (ADR-047): what the Chains tab
 * shows. The scan takes up to half a minute, so it runs as one job in the
 * background, in slices that leave the page responsive: closing the dialog
 * does not stop it, and the tab shows where it got to when opened again. A
 * finished scan is kept until the shop data changes. Lazy code only
 * (ADR-021): it pulls in the valuation.
 *
 * @module app/chains-data
 */

import type { ChainSearch } from '../dialogs/chains-panel.js';
import type { FlipDataSource } from '../favorites/flip-alerts.js';
import type { Trade } from '../types.js';
import { type ChainScanOptions, type ChainScanStep, scanChains } from '../valuation/chain-scan.js';
import { BASE_CURRENCY } from '../valuation/valuation-model.js';
import { isHiddenTrade } from './hidden-shops-setup.js';
import { getRestoredValuation } from './restored-valuation.js';

/** Emeralds a diamond is taken to be worth when the shop data has no diamond price, to size the budgets */
const FALLBACK_DIAMOND_VALUE = 144;
/** Ways to hold each item kept per trade: wider than a single search's, as the scan may take half a minute */
const SCAN_BEAM_WIDTH = 12;
/** How long the scan runs before it lets the page paint and react */
const SLICE_MS = 40;

/** The scan of one set of trades and who watches it */
interface ScanJob {
    readonly trades: readonly Trade[];
    latest: ChainScanStep | undefined;
    readonly listeners: Set<(step: ChainScanStep) => void>;
    /** Set when newer shop data replaces it: it stops at its next slice */
    cancelled: boolean;
}

let job: ScanJob | undefined;

/**
 * Give the page a turn: a timeout, which, unlike an animation frame, also runs in a background tab
 * @returns Resolves on the next turn
 */
function nextTurn(): Promise<void> {
    return new Promise((resolve) => { setTimeout(resolve, 0); });
}

/**
 * Run a scan in slices, telling the listeners after each slice
 * @param scan - The job
 * @param options - Scan options
 */
async function runJob(scan: ScanJob, options: ChainScanOptions): Promise<void> {
    let sliceStart = performance.now();
    for (const step of scanChains(scan.trades, options)) {
        scan.latest = step;
        if (!step.done && performance.now() - sliceStart < SLICE_MS) { continue; }
        for (const listener of scan.listeners) { listener(step); }
        if (step.done) { return; }
        await nextTurn();
        if (scan.cancelled) { return; }
        sliceStart = performance.now();
    }
}

/**
 * Set up the chain scan over the current trades. Currencies count at what
 * shops pay for them in emeralds (their sell rate), so a chain's profit can
 * be cashed in.
 * @param dataLoader - The shop data
 * @param isHidden - Trades in hidden shops, left out (ADR-042)
 * @returns The scan, or undefined before the first load
 */
export function getChainSearch(
    dataLoader: Pick<FlipDataSource, 'getAllTrades' | 'getPriceTables'>,
    isHidden: (trade: Readonly<Trade>) => boolean = isHiddenTrade
): ChainSearch | undefined {
    const valuation = getRestoredValuation(dataLoader.getPriceTables());
    if (!valuation) { return undefined; }
    const graph = valuation.currencies;
    // Emerald is what values are counted in, so it is always a currency worth 1
    const currencies = [BASE_CURRENCY, ...graph.currencies.filter(name => name.toLowerCase() !== BASE_CURRENCY.toLowerCase())];
    const known = new Set(currencies.map(name => name.toLowerCase()));
    const isCurrency = (name: string): boolean => known.has(name.toLowerCase());
    const getCashValue = (name: string): number | undefined => {
        if (name.toLowerCase() === BASE_CURRENCY.toLowerCase()) { return 1; }
        return isCurrency(name) ? graph.quote(name, BASE_CURRENCY)?.sell : undefined;
    };
    const diamondValue = valuation.getValue('Diamond');
    const trades = dataLoader.getAllTrades();
    return {
        isCurrency,
        diamondValue,
        watch: (listener) => {
            if (job?.trades !== trades) {
                if (job) { job.cancelled = true; }
                const started: ScanJob = { trades, latest: undefined, listeners: new Set(), cancelled: false };
                job = started;
                void runJob(started, {
                    isHidden, currencies, getCashValue,
                    beamWidth: SCAN_BEAM_WIDTH,
                    diamondValue: diamondValue ?? FALLBACK_DIAMOND_VALUE,
                    getValue: name => valuation.getValue(name),
                });
            }
            const watched = job;
            watched.listeners.add(listener);
            const { latest } = watched;
            if (latest) { queueMicrotask(() => { listener(latest); }); }
            return () => { watched.listeners.delete(listener); };
        },
    };
}
