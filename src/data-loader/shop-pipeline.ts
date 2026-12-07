/**
 * Shop data pipeline (ADR-032): turns the downloaded shop data into trades,
 * prices and deal percentages. It is the costly part of a (re)load, so it
 * runs in the shop data worker (shop-data.worker.ts); the main thread only
 * runs it when no worker can be started (shop-processor.ts).
 *
 * Everything it returns is plain data that can be posted between threads
 * (shop-worker-protocol.ts).
 *
 * @module data-loader/shop-pipeline
 */

import * as v from 'valibot';

import { isChestFull } from '../chest-space.js';
import { mergeIdenticalRecipes } from '../identical-trades.js';
import { processTrade } from '../library.js';
import { createDeviationCalculator } from '../search/deviation-calculator.js';
import { getTradeKey } from '../trade-key.js';
import type { MappingRule, Trade } from '../types.js';
import { buildValuation } from '../valuation/valuation.js';
import { toPriceTables } from '../valuation/valuation-model.js';
import { ShopDataSchema } from './shop-data-schema.js';
import type { PipelineResult } from './shop-worker-protocol.js';

/**
 * Parse, validate and process the shop data, then price it: trades with
 * their keys, the valuation's price tables and every trade's deviation.
 * Identical trades of a shop become one (ADR-045); trades of a shop whose
 * chest is full are marked (ADR-038).
 * Reads the config, core block and block conversion stores, which must be loaded.
 * @param payload - Body of the shop data response (JSON)
 * @param rules - Mapping rules (trade_conversions.json)
 * @returns Processed data, or `invalid` when the JSON is not shop data
 * @throws SyntaxError when the payload is not JSON
 *
 * @example
 * const result = processShopPayload(await response.text(), rules);
 * if (result.kind === 'processed') { restoreValuation(result.data.prices); }
 */
export function processShopPayload(payload: string, rules: readonly MappingRule[]): PipelineResult {
    const json: unknown = JSON.parse(payload);
    const parsed = v.safeParse(ShopDataSchema, json);
    if (!parsed.success) { return { kind: 'invalid' }; }

    const trades: Trade[] = [];
    const keys: string[] = [];
    for (const shop of parsed.output.data) {
        const chestFull = isChestFull(shop);
        for (const recipe of mergeIdenticalRecipes(shop.recipes)) {
            const processed = processTrade(recipe, shop, rules);
            const trade = chestFull ? { ...processed, chestFull } : processed;
            trades.push(trade);
            keys.push(getTradeKey(trade));
        }
    }

    const valuation = buildValuation(trades);
    const getDeviation = createDeviationCalculator(valuation);
    return {
        kind: 'processed',
        data: {
            trades,
            keys,
            prices: toPriceTables(valuation),
            deviations: trades.map(trade => getDeviation(trade)),
        },
    };
}
