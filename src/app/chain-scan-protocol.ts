/**
 * Messages between the page and the chain scan workers (ADR-047): the page
 * sends each worker the trades, the price tables and its share of the
 * starts; the worker answers with its progress.
 *
 * @module app/chain-scan-protocol
 */

import type { PipelineSettings } from '../data-loader/shop-worker-protocol.js';
import type { Trade } from '../types.js';
import type { Holding } from '../valuation/chain-model.js';
import type { WireChain } from '../valuation/chain-scan.js';
import type { PriceTables } from '../valuation/valuation-model.js';

/** Scan these starts */
export interface ChainScanRequest {
    /** The stores the valuation reads, as the shop data worker gets them */
    readonly settings: Omit<PipelineSettings, 'rules'>;
    /** Trades outside hidden shops */
    readonly trades: readonly Trade[];
    readonly tables: PriceTables;
    readonly starts: readonly Holding[];
    readonly diamondValue: number;
    readonly beamWidth: number;
}

/** How far a worker got */
export interface ChainScanProgress {
    /** Starts searched, with a fraction for the one under way */
    readonly searched: number;
    /** Its most profitable chains, when they changed since the last message */
    readonly chains: readonly WireChain[] | undefined;
    readonly done: boolean;
}
