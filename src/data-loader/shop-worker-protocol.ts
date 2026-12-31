/**
 * Messages between the page and the shop data worker (ADR-032). The worker
 * sends the trades in parts: the page reads (deserialises) each message in a
 * task of its own, and one message with all ~7k trades would block it for
 * longer than a frame.
 *
 * Types only and the splitting/joining of results, so the page can use it
 * without loading the pipeline.
 *
 * @module data-loader/shop-worker-protocol
 */

import type { AppConfig } from '../app-config.js';
import type { DeviationResult } from '../search/deviation.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import type { PriceTables } from '../valuation/valuation-model.js';
import type { ValuationSettings } from '../valuation/valuation-settings.js';
import type { MappingRule } from './mapping-rules.js';

/** Trades, their keys, prices and deviations of one version of the shop data */
export interface ProcessedShopData {
    readonly trades: readonly Trade[];
    /** Trade key of each trade (same order), see `getTradeKey()` */
    readonly keys: readonly string[];
    /** Price tables; `restoreValuation()` makes them a valuation again */
    readonly prices: PriceTables;
    /** Deviation of each trade (same order) at these prices */
    readonly deviations: readonly (DeviationResult | undefined)[];
}

/** Outcome of the pipeline: processed data, or shop data that failed validation */
export type PipelineResult =
    | { readonly kind: 'processed'; readonly data: ProcessedShopData }
    | { readonly kind: 'invalid' };

/**
 * Everything the pipeline reads besides the shop data: the valuation settings and the mapping
 * rules. The page builds them from its stores and sends them to the worker once, and again when
 * they change; the scripts read them from the files in public/.
 */
export interface PipelineSettings extends ValuationSettings {
    readonly config: AppConfig;
    readonly coreBlocks: readonly string[];
    readonly blockConversions: BlockConversions;
    readonly rules: readonly MappingRule[];
}

/**
 * Message from the page to the shop data worker. The worker keeps the latest
 * settings and uses them for the requests that follow (messages arrive in the
 * order they were sent), so the page sends them only when they change.
 */
export type ShopWorkerRequest =
    | { readonly kind: 'settings'; readonly settings: PipelineSettings }
    | {
        readonly kind: 'process';
        readonly id: number;
        /** Body of the shop data response */
        readonly payload: string;
        /** Optional 30-day smoothed historical prices keyed by `item|currency` */
        readonly historyPrices?: ReadonlyMap<string, number> | undefined;
    };

/**
 * Whether two settings are the same, by the identity of their parts: the stores
 * and the rules replace their values rather than change them
 * @param a - Settings
 * @param b - Settings
 * @returns True if nothing needs sending to a worker that has `a` when `b` is current
 */
export function isSameSettings(a: Readonly<PipelineSettings>, b: Readonly<PipelineSettings>): boolean {
    return a.config === b.config && a.coreBlocks === b.coreBlocks && a.blockConversions === b.blockConversions && a.rules === b.rules;
}

/** A message with the result for a request: trades (several), then prices; or that the data was invalid */
export type ShopWorkerResult =
    | { readonly id: number; readonly kind: 'trades'; readonly trades: readonly Trade[]; readonly keys: readonly string[]; readonly deviations: readonly (DeviationResult | undefined)[] }
    | { readonly id: number; readonly kind: 'done'; readonly prices: PriceTables }
    | { readonly id: number; readonly kind: 'invalid' };

/** Message from the shop data worker: part of a result, or why a request failed (unreadable JSON) */
export type ShopWorkerResponse = ShopWorkerResult | { readonly id: number; readonly kind: 'error'; readonly error: string };

/**
 * Split a pipeline result into the messages that carry it to the page. The
 * messages are made one at a time, so the sender can post each before the next
 * is made and never holds the result and all its parts together.
 * @param id - Request id
 * @param result - Pipeline result
 * @param tradesPerMessage - Most trades in one message
 * @yields Messages in sending order: trades, then prices; or a single `invalid`
 *
 * @example
 * for (const message of toWorkerMessages(id, result, 1000)) { postMessage(message); }
 */
export function* toWorkerMessages(id: number, result: PipelineResult, tradesPerMessage: number): Generator<ShopWorkerResult, void> {
    if (result.kind === 'invalid') {
        yield { id, kind: 'invalid' };
        return;
    }
    const { trades, keys, deviations, prices } = result.data;
    for (let start = 0; start < trades.length; start += tradesPerMessage) {
        const end = start + tradesPerMessage;
        yield { id, kind: 'trades', trades: trades.slice(start, end), keys: keys.slice(start, end), deviations: deviations.slice(start, end) };
    }
    yield { id, prices, kind: 'done' };
}

/**
 * Join the messages of one request back into its result
 * @returns Function to call with each message in arrival order; returns the result with the last one
 *
 * @example
 * const collect = createResultCollector();
 * worker.onmessage = event => { const result = collect(event.data); if (result) { use(result); } };
 */
export function createResultCollector(): (message: ShopWorkerResult) => PipelineResult | undefined {
    const trades: Trade[] = [];
    const keys: string[] = [];
    const deviations: (DeviationResult | undefined)[] = [];
    return (message) => {
        if (message.kind === 'trades') {
            trades.push(...message.trades);
            keys.push(...message.keys);
            deviations.push(...message.deviations);
        } else if (message.kind === 'invalid') {
            return { kind: 'invalid' };
        }
        return message.kind === 'done' ? { kind: 'processed', data: { trades, keys, deviations, prices: message.prices } } : undefined;
    };
}
