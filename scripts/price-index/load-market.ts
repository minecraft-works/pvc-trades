/**
 * Load `public/data.json` with the app's own pipeline and valuation, for the
 * price index investigation scripts (ADR-037 draft). Reads local files only.
 * @module scripts/price-index/load-market
 */
import { readFileSync } from 'node:fs';

import * as v from 'valibot';

import { processShopPayload } from '../../src/data-loader/shop-pipeline';
import { blockConversionsStore } from '../../src/stores/block-conversions-store';
import { configStore } from '../../src/stores/config-store';
import { coreBlocksStore } from '../../src/stores/core-blocks-store';
import { type AppConfig, AppConfigSchema, BlockConversionsSchema, MappingRuleSchema, type Trade } from '../../src/types';
import { countIndependentShops } from '../../src/valuation/statistics';
import { buildValuation } from '../../src/valuation/valuation';
import type { Valuation } from '../../src/valuation/valuation-model';
import type { ShopLocation } from './price-index';

/** Everything the investigation scripts start from */
export interface Market {
    readonly config: AppConfig;
    readonly trades: readonly Trade[];
    readonly valuation: Valuation;
    /** Emerald value (graph mid rate) of each graph currency, lowercase; Emerald is 1 */
    readonly rates: ReadonlyMap<string, number>;
    /** The app's independent-shop count (ADR-001) */
    readonly countShops: (shops: readonly ShopLocation[]) => number;
}

function readJson<T>(path: string, schema: v.GenericSchema<unknown, T>): T {
    const parsed = v.safeParse(schema, JSON.parse(readFileSync(path, 'utf8')));
    if (!parsed.success) { throw new Error(`Invalid ${path}: ${v.summarize(parsed.issues)}`); }
    return parsed.output;
}

function countShops(shops: readonly ShopLocation[]): number {
    return countIndependentShops(shops.map(shop => ({ ...shop, price: 0 })));
}

/**
 * Set up the stores like the snapshot job and value the local shop data
 * @returns Trades, valuation and rates
 */
export function loadMarket(): Market {
    const config = readJson('public/config.json', AppConfigSchema);
    configStore.set(config);
    coreBlocksStore.set(readJson('public/core_currencies.json', v.array(v.string())));
    blockConversionsStore.set(readJson('public/block_conversions.json', BlockConversionsSchema));
    const rules = readJson('public/trade_conversions.json', v.array(MappingRuleSchema));
    const processed = processShopPayload(readFileSync('public/data.json', 'utf8'), rules);
    if (processed.kind !== 'processed') { throw new Error('public/data.json does not match ShopDataSchema'); }
    const { trades } = processed.data;
    const valuation = buildValuation(trades);
    const rates = new Map<string, number>([['emerald', 1]]);
    for (const currency of valuation.currencies.currencies) {
        const mid = valuation.currencies.quote(currency, 'Emerald')?.mid;
        if (mid !== undefined) { rates.set(currency.toLowerCase(), mid); }
    }
    return { config, trades, valuation, rates, countShops };
}
