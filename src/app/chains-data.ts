/**
 * Trade chains of the current shop data (ADR-047): what the Chains tab
 * shows. The scan takes a minute or more, so it runs as one job in a few
 * module workers, each searching a share of the starts; the page merges
 * what they find. Closing the dialog does not stop it, and the tab shows
 * where it got to when opened again. A finished scan is kept until the shop
 * data changes or the player refreshes it. Where workers can't run, it runs
 * on the main thread in slices that leave the page responsive, with a
 * narrower search. Lazy code only (ADR-021): it pulls in the valuation.
 *
 * @module app/chains-data
 */

import type { ChainSearch } from '../dialogs/chains-panel.js';
import type { FlipDataSource } from '../favorites/flip-alerts.js';
import { getValuationSettings, type PageValuationSettings } from '../stores/valuation-settings.js';
import type { Trade } from '../types.js';
import { createChainLookups, findStartCurrencies } from '../valuation/chain-lookups.js';
import type { Chain, Holding } from '../valuation/chain-model.js';
import { type ChainScanStep, fromWireChains, getChainStarts, mergeScannedChains, scanChains } from '../valuation/chain-scan.js';
import type { PriceTables } from '../valuation/valuation-model.js';
import workerUrl from './chain-scan.worker.ts?worker&url';
import type { ChainScanProgress, ChainScanRequest } from './chain-scan-protocol.js';
import { isHiddenTrade } from './hidden-shops-setup.js';
import { getRestoredValuation } from './restored-valuation.js';

/** Emeralds a diamond is taken to be worth when the shop data has no diamond price, to size the budgets */
const FALLBACK_DIAMOND_VALUE = 144;
/** Ways to hold each item kept per trade in a worker: wide, as nothing waits for it */
const SCAN_BEAM_WIDTH = 32;
/** Narrower on the main thread, where one trade of the search must fit between frames */
const MAIN_THREAD_BEAM_WIDTH = 12;
/** Most workers at once: each holds its own copy of the trades */
const MAX_SCAN_WORKERS = 4;
/** How long the main thread scan runs before it lets the page paint and react */
const SLICE_MS = 40;

/** What a scan searches */
interface ScanInput {
    /** Trades outside hidden shops */
    readonly trades: readonly Trade[];
    readonly tables: PriceTables;
    readonly starts: readonly Holding[];
    readonly diamondValue: number;
    readonly getValue: (name: string) => number | undefined;
    readonly getCashValue: (name: string) => number | undefined;
    /** The page's valuation settings when the scan started */
    readonly settings: PageValuationSettings;
}

/** The scan of one set of trades and who watches it */
interface ScanJob {
    /** The shop data's trades it was started for */
    readonly source: readonly Trade[];
    latest: ChainScanStep | undefined;
    readonly listeners: Set<(step: ChainScanStep) => void>;
    /** Set when it is replaced: its workers end, its slices stop */
    stopped: boolean;
    workers: readonly Worker[];
}

let job: ScanJob | undefined;
let workersFailed = typeof Worker === 'undefined';

/** The part of the Trusted Types API used here (not in TypeScript's DOM typings) */
interface TrustedTypesApi {
    createPolicy: (name: string, rules: { createScriptURL: (value: string) => string }) => { createScriptURL: (value: string) => string };
}

/** The `chain-scan-worker` policy: a policy name can be created only once */
let workerPolicy: { createScriptURL: (value: string) => string } | undefined;

/**
 * The worker URL as the page's CSP (`require-trusted-types-for`) accepts it:
 * through the `chain-scan-worker` policy, which passes only this URL
 * @returns Trusted script URL, or the plain URL in browsers without Trusted Types
 */
function trustedWorkerUrl(): string {
    const { trustedTypes } = globalThis as { trustedTypes?: TrustedTypesApi };
    workerPolicy ??= trustedTypes?.createPolicy('chain-scan-worker', {
        createScriptURL: (value) => {
            if (value !== workerUrl) { throw new TypeError(`Not the chain scan worker: ${value}`); }
            return value;
        },
    });
    return workerPolicy ? workerPolicy.createScriptURL(workerUrl) : workerUrl;
}

function publish(scan: ScanJob, step: ChainScanStep): void {
    if (scan.stopped) { return; }
    scan.latest = step;
    for (const listener of scan.listeners) { listener(step); }
}

function stopJob(scan: ScanJob): void {
    scan.stopped = true;
    for (const worker of scan.workers) { worker.terminate(); }
    scan.workers = [];
}

/**
 * Give the page a turn: a timeout, which, unlike an animation frame, also runs in a background tab
 * @returns Resolves on the next turn
 */
function nextTurn(): Promise<void> {
    return new Promise((resolve) => { setTimeout(resolve, 0); });
}

/**
 * Run the scan on the main thread in slices, telling the listeners after each slice
 * @param scan - The job
 * @param input - What to search
 */
async function runOnMainThread(scan: ScanJob, input: ScanInput): Promise<void> {
    const { trades, settings, ...options } = input;
    let sliceStart = performance.now();
    const steps = scanChains(trades, {
        ...options, blockConversions: settings.blockConversions, currencies: [], beamWidth: MAIN_THREAD_BEAM_WIDTH,
    });
    for (const step of steps) {
        if (scan.stopped) { return; }
        if (!step.done && performance.now() - sliceStart < SLICE_MS) { continue; }
        publish(scan, step);
        if (step.done) { return; }
        await nextTurn();
        sliceStart = performance.now();
    }
}

/**
 * Deal the starts out to the workers in turn, so each gets cheap and dear ones
 * @param starts - All starts
 * @param count - Workers
 * @returns Each worker's share
 */
function shareStarts(starts: readonly Holding[], count: number): readonly (readonly Holding[])[] {
    const shares: Holding[][] = Array.from({ length: count }, () => []);
    for (const [index, start] of starts.entries()) { shares[index % count]?.push(start); }
    return shares.filter(share => share.length > 0);
}

/**
 * Run the scan in workers, merging their progress; if one fails, the whole
 * scan runs again on the main thread
 * @param scan - The job
 * @param input - What to search
 */
function runInWorkers(scan: ScanJob, input: ScanInput): void {
    const { settings } = input;
    const count = Math.min(MAX_SCAN_WORKERS, Math.max(1, navigator.hardwareConcurrency - 1));
    const shares = shareStarts(input.starts, count);
    const progress = shares.map(() => ({ searched: 0, chains: [] as readonly Chain[], done: false }));
    let chains: readonly Chain[] = [];
    const fail = (): void => {
        if (scan.stopped) { return; }
        workersFailed = true;
        for (const worker of scan.workers) { worker.terminate(); }
        scan.workers = [];
        void runOnMainThread(scan, input);
    };
    const onProgress = (index: number, message: ChainScanProgress): void => {
        const share = progress[index];
        if (!share) { return; }
        share.searched = message.searched;
        share.done = message.done;
        if (message.chains) {
            share.chains = fromWireChains(message.chains, input.trades);
            chains = mergeScannedChains(progress.map(entry => entry.chains));
        }
        const done = progress.every(entry => entry.done);
        publish(scan, { searched: progress.reduce((sum, entry) => sum + entry.searched, 0), total: input.starts.length, chains, done });
        if (done) { stopJob(scan); }
    };
    try {
        scan.workers = shares.map((starts, index) => {
            const worker = new Worker(trustedWorkerUrl(), { type: 'module', name: 'chain-scan' });
            worker.addEventListener('message', (event: Readonly<MessageEvent<ChainScanProgress>>) => { onProgress(index, event.data); });
            worker.addEventListener('error', fail);
            worker.addEventListener('messageerror', fail);
            const request: ChainScanRequest = { settings, starts, trades: input.trades, tables: input.tables, diamondValue: input.diamondValue, beamWidth: SCAN_BEAM_WIDTH };
            worker.postMessage(request);
            return worker;
        });
    } catch {
        fail();
    }
}

/**
 * Start scanning, telling these listeners
 * @param source - The shop data's trades
 * @param input - What to search
 * @param listeners - Who watches it
 * @returns The job
 */
function startJob(source: readonly Trade[], input: ScanInput, listeners: Set<(step: ChainScanStep) => void>): ScanJob {
    const started: ScanJob = { source, listeners, latest: undefined, stopped: false, workers: [] };
    publish(started, { searched: 0, total: input.starts.length, chains: [], done: false });
    if (workersFailed) {
        void runOnMainThread(started, input);
    } else {
        runInWorkers(started, input);
    }
    return started;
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
    const tables = dataLoader.getPriceTables();
    const valuation = getRestoredValuation(tables);
    if (!tables || !valuation) { return undefined; }
    const { isCurrency, getValue, getCashValue, diamondValue } = createChainLookups(valuation);
    const source = dataLoader.getAllTrades();
    const currencies = findStartCurrencies(source, getValue, getValuationSettings().blockConversions);
    const startNames = new Set(currencies.map(name => name.toLowerCase()));
    const input = (): ScanInput => {
        const trades = source.filter(trade => !isHidden(trade));
        const shared = { getValue, getCashValue, diamondValue: diamondValue ?? FALLBACK_DIAMOND_VALUE };
        return { ...shared, trades, tables, settings: getValuationSettings(), starts: getChainStarts({ ...shared, currencies }) };
    };
    const restart = (): ScanJob => {
        const listeners = job?.listeners ?? new Set();
        if (job) { stopJob(job); }
        job = startJob(source, input(), listeners);
        return job;
    };
    return {
        diamondValue,
        // Bank notes and inactivity certificates have no sell rate, but are shown by their plain name too
        isCurrency: name => isCurrency(name) || startNames.has(name.toLowerCase()),
        refresh: () => { restart(); },
        watch: (listener) => {
            const current = job?.source === source ? job : restart();
            current.listeners.add(listener);
            const { latest } = current;
            if (latest) { queueMicrotask(() => { listener(latest); }); }
            return () => { current.listeners.delete(listener); };
        },
    };
}
