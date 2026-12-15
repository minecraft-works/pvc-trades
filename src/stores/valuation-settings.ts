/**
 * The page's valuation settings, from its stores: what the valuation and
 * the shop data pipeline are given (valuation/valuation-settings.ts), since
 * they read no store themselves.
 *
 * @module stores/valuation-settings
 */

import type { AppConfig } from '../app-config.js';
import type { ValuationSettings } from '../valuation/valuation-settings.js';
import { blockConversionsStore } from './block-conversions-store.js';
import { configStore } from './config-store.js';
import { coreBlocksStore } from './core-blocks-store.js';

/** The valuation settings of the page: the whole config, as the shop data worker takes it */
export interface PageValuationSettings extends ValuationSettings {
    readonly config: AppConfig;
}

/**
 * The current config, core blocks and block conversions. Each part is the
 * store's own value, which a store replaces rather than changes, so settings
 * taken at different times can be compared part by part.
 * @returns Settings for the valuation and the shop data pipeline
 *
 * @example
 * const valuation = restoreValuation(tables, getValuationSettings());
 */
export function getValuationSettings(): PageValuationSettings {
    return { config: configStore.get(), coreBlocks: coreBlocksStore.get(), blockConversions: blockConversionsStore.get() };
}
