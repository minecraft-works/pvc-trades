/**
 * Valuation settings
 *
 * What the valuation reads besides the trades: the `analysis` thresholds of
 * config.json, the core currencies (core_currencies.json) and the block
 * conversions (block_conversions.json). Every function of the valuation
 * pipeline takes them as a parameter and never reads a store, so the page,
 * the shop data worker (ADR-032), the Node scripts and the tests each pass
 * their own. `PipelineSettings` (data-loader/shop-worker-protocol.ts) is one.
 *
 * @module valuation/valuation-settings
 */

import type { AppConfig } from '../app-config.js';
import type { BlockConversions } from './block-conversions.js';

/** The settings of a valuation (ADR-018, ADR-019) */
export interface ValuationSettings {
    /** Only `analysis` is read: independent shops required, cluster distance, iterations */
    readonly config: Pick<AppConfig, 'analysis'>;
    /** Core currency blocks, in the order of core_currencies.json */
    readonly coreBlocks: readonly string[];
    /** Blocks and the base item they are made of */
    readonly blockConversions: BlockConversions;
}
