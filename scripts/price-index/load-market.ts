/**
 * Load `public/data.json` with the app's own pipeline and valuation, for the
 * price index investigation scripts (ADR-037 draft). Reads local files only.
 * @module scripts/price-index/load-market
 */
import { readFileSync } from 'node:fs';

import type { AppConfig } from '../../src/app-config';
import { processShopPayload } from '../../src/data-loader/shop-pipeline';
import type { PipelineSettings } from '../../src/data-loader/shop-worker-protocol';
import type { Trade } from '../../src/types';
import { countIndependentShops } from '../../src/valuation/statistics';
import { buildValuation } from '../../src/valuation/valuation';
import type { Valuation } from '../../src/valuation/valuation-model';
import { loadPipelineSettings } from '../pipeline/pipeline-settings';
import type { ShopLocation } from './price-index';

/** Everything the investigation scripts start from */
export interface Market {
    readonly config: AppConfig;
    /** The settings the trades were processed and valued with */
    readonly settings: PipelineSettings;
    readonly trades: readonly Trade[];
    readonly valuation: Valuation;
    /** Emerald value (graph mid rate) of each graph currency, lowercase; Emerald is 1 */
    readonly rates: ReadonlyMap<string, number>;
    /** The app's independent-shop count (ADR-001) */
    readonly countShops: (shops: readonly ShopLocation[]) => number;
}

/**
 * Load the settings like the snapshot job and value the local shop data
 * @returns Trades, valuation and rates
 */
export function loadMarket(): Market {
    const settings = loadPipelineSettings();
    const processed = processShopPayload(readFileSync('public/data.json', 'utf8'), settings);
    if (processed.kind !== 'processed') { throw new Error('public/data.json does not match ShopDataSchema'); }
    const { trades } = processed.data;
    const valuation = buildValuation(trades, settings);
    const rates = new Map<string, number>([['emerald', 1]]);
    for (const currency of valuation.currencies.currencies) {
        const mid = valuation.currencies.quote(currency, 'Emerald')?.mid;
        if (mid !== undefined) { rates.set(currency.toLowerCase(), mid); }
    }
    const countShops = (shops: readonly ShopLocation[]): number =>
        countIndependentShops(shops.map(shop => ({ ...shop, price: 0 })), settings);
    return { settings, trades, valuation, rates, countShops, config: settings.config };
}