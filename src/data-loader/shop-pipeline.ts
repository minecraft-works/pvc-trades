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

import { getUsesThatFit, isChestFull } from '../chest-space.js';
import { mergeIdenticalRecipes } from '../identical-trades.js';
import { processTrade } from '../library.js';
import { createDeviationCalculator } from '../search/deviation-calculator.js';
import { getTradeKey } from '../trade-key.js';
import type { Recipe, Shop, Trade } from '../types.js';
import type { MarketPriceMap } from '../valuation/market-price.js';
import { buildValuation } from '../valuation/valuation.js';
import { toPriceTables } from '../valuation/valuation-model.js';
import type { MappingRule } from './mapping-rules.js';
import { withoutReportedAtPlayerShops } from './reported-shop-places.js';
import { ShopDataSchema } from './shop-data-schema.js';
import type { PipelineResult, PipelineSettings } from './shop-worker-protocol.js';

/**
 * Process one recipe with what its shop's chest leaves of it (ADR-038): a
 * full chest, or no room for even one payment, marks it `chestFull`; room for
 * only some payments caps its stock there and records the cap as `roomLimit`.
 * @param recipe - Recipe of the shop
 * @param shop - Its shop, with every recipe (what the chest holds)
 * @param shopFull - Whether the shop's items alone fill the chest
 * @param rules - Mapping rules
 * @returns The trade
 */
function processTradeInChest(recipe: Readonly<Recipe>, shop: Readonly<Shop>, shopFull: boolean, rules: readonly MappingRule[]): Trade {
    if (shopFull) { return { ...processTrade(recipe, shop, rules), chestFull: true }; }
    const uses = getUsesThatFit(shop, recipe);
    if (uses <= 0 && recipe.stock > 0) { return { ...processTrade(recipe, shop, rules), chestFull: true }; }
    if (uses >= recipe.stock) { return processTrade(recipe, shop, rules); }
    return { ...processTrade({ ...recipe, stock: uses }, shop, rules), roomLimit: uses };
}

/**
 * Parse, validate and process the shop data, then price it: trades with
 * their keys, the valuation's price tables and every trade's deviation.
 * Identical trades of a shop become one (ADR-045); trades of a shop whose
 * chest is full are marked (ADR-038).
 * Reads no store: everything it needs is in the settings, the block
 * conversions too, which it passes on to the item identity helpers.
 * @param payload - Body of the shop data response (JSON)
 * @param settings - Mapping rules (trade_conversions.json) and the valuation settings
 * @param historyPrices - Optional 30-day smoothed historical prices keyed by `result|cost`
 * @returns Processed data, or `invalid` when the JSON is not shop data
 * @throws SyntaxError when the payload is not JSON
 *
 * @example
 * const result = processShopPayload(await response.text(), settings);
 * if (result.kind === 'processed') { restoreValuation(result.data.prices, settings); }
 */
export function processShopPayload(payload: string, settings: PipelineSettings, historyPrices?: MarketPriceMap): PipelineResult {
    const json: unknown = JSON.parse(payload);
    const parsed = v.safeParse(ShopDataSchema, json);
    if (!parsed.success) { return { kind: 'invalid' }; }

    const trades: Trade[] = [];
    const keys: string[] = [];
    for (const shop of withoutReportedAtPlayerShops(parsed.output.data)) {
        const shopFull = isChestFull(shop);
        for (const recipe of mergeIdenticalRecipes(shop.recipes)) {
            const trade = processTradeInChest(recipe, shop, shopFull, settings.rules);
            trades.push(trade);
            keys.push(getTradeKey(trade));
        }
    }

    const valuation = buildValuation(trades, settings, historyPrices);
    const getDeviation = createDeviationCalculator(valuation, settings);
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
