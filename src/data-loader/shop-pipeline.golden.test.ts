/**
 * Golden test of the shop data pipeline and the valuation: a generated
 * market of several currencies, blocks, two-item costs, shulker boxes and
 * custom currencies, priced end to end. The expected values were recorded
 * before the valuation took its settings as a parameter; a change here is
 * a change in the Deal %, the prices or the price history.
 */
import { createHash } from 'node:crypto';

import { describe, expect, test } from 'vitest';

import { setupTestStores, TEST_SETTINGS } from '../test-fixtures.js';
import { summarizeMarket } from '../valuation/market-summary.js';
import { buildValuation } from '../valuation/valuation.js';
import { restoreValuation } from '../valuation/valuation-model.js';
import { processShopPayload } from './shop-pipeline.js';

setupTestStores();

/**
 * Deterministic pseudo-random numbers (mulberry32)
 * @param seed - Seed
 * @returns Next number in [0, 1)
 */
function createRandom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6D_2B_79_F5) >>> 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
    };
}

interface Stack { readonly type: string; readonly name: string; readonly amount: number; readonly enchant?: Record<string, number>; readonly lore?: readonly string[] }

/** Emerald value of one unit of each good */
const GOODS: readonly (readonly [string, number])[] = [
    ['SAND', 0.05], ['ELYTRA', 400], ['GOLDEN_CARROT', 0.5], ['SHULKER_SHELL', 12], ['TOTEM_OF_UNDYING', 30],
    ['OAK_LOG', 0.1], ['NETHER_QUARTZ', 0.2], ['COAL', 0.15], ['LAPIS_LAZULI', 0.3], ['REDSTONE', 0.12],
];

/** Currencies with their emerald value per unit */
const CURRENCIES: readonly (readonly [Stack, number])[] = [
    [{ type: 'EMERALD', name: '', amount: 1 }, 1],
    [{ type: 'EMERALD_BLOCK', name: '', amount: 1 }, 9],
    [{ type: 'DIAMOND', name: '', amount: 1 }, 12],
    [{ type: 'DIAMOND_BLOCK', name: '', amount: 1 }, 108],
    [{ type: 'NETHERITE_INGOT', name: '', amount: 1 }, 200],
    [{ type: 'GOLD_INGOT', name: '', amount: 1 }, 0.8],
    [{ type: 'IRON_BLOCK', name: '', amount: 1 }, 2.5],
    [{ type: 'PAPER', name: 'BB Coin', amount: 1, enchant: { LOYALTY: 10 } }, 3],
];

const pick = <T,>(random: () => number, items: readonly T[]): T => items[Math.floor(random() * items.length)] ?? items[0] as T;

/**
 * A recipe giving `result` for its value in `currency`, the price off by up to ±40 %
 * @param random - Random numbers
 * @param result - Item given
 * @param value - Emerald value of one unit
 * @param currency - Currency stack and its emerald value
 * @returns Recipe in data.json shape
 */
function priced(random: () => number, result: Stack, value: number, currency: readonly [Stack, number]): object {
    const [stack, rate] = currency;
    const amount = Math.max(1, Math.min(64, Math.round((value * result.amount * (0.6 + random() * 0.8)) / rate)));
    return { resultItem: result, item1: { ...stack, amount }, stock: Math.floor(random() * 6) };
}

function shopRecipes(random: () => number, index: number): object[] {
    const recipes: object[] = [];
    for (let count = 0; count < 6; count++) {
        const [type, value] = pick(random, GOODS);
        const amount = value < 1 ? 64 : 1;
        const recipe = priced(random, { type, amount, name: '' }, value, pick(random, CURRENCIES));
        // Some shops buy instead of sell: swap the sides
        if (random() < 0.25) {
            const { resultItem, item1, stock } = recipe as { resultItem: Stack; item1: Stack; stock: number };
            recipes.push({ stock, resultItem: item1, item1: resultItem });
        } else {
            recipes.push(recipe);
        }
    }
    // Currency exchange: a currency for another
    const [from, fromValue] = pick(random, CURRENCIES);
    recipes.push(priced(random, { ...from, amount: 1 }, fromValue, pick(random, CURRENCIES)));
    if (index % 5 === 0) {
        recipes.push({ resultItem: { type: 'ELYTRA', name: '', amount: 1 }, item1: { type: 'DIAMOND', name: '', amount: 20 }, item2: { type: 'EMERALD', name: '', amount: 30 }, stock: 1 });
    }
    if (index % 7 === 0) {
        recipes.push({ resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 27x SAND', '- 10x OAK_LOG'] }, item1: { type: 'EMERALD', name: '', amount: 3 }, stock: 2 });
    }
    return recipes;
}

function generateMarket(seed: number, shops: number): string {
    const random = createRandom(seed);
    const data = Array.from({ length: shops }, (_, index) => ({
        shopOwner: `Owner ${String(index % 23)}`,
        location: `${String(Math.round(random() * 4000 - 2000))}.0, 64.0, ${String(Math.round(random() * 4000 - 2000))}.0`,
        world: index % 9 === 0 ? 'world_nether' : 'world',
        recipes: shopRecipes(random, index),
    }));
    return JSON.stringify({ data });
}

const replacer = (_key: string, value: unknown): unknown => (value instanceof Map ? [...value] : value);
const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value, replacer)).digest('hex').slice(0, 16);

describe('golden market', () => {
    test('prices a generated market exactly as before', () => {
        const result = processShopPayload(generateMarket(20_261_213, 120), TEST_SETTINGS);
        if (result.kind !== 'processed') { throw new Error('expected processed data'); }
        const { trades, deviations, prices } = result.data;
        const valuation = buildValuation(trades, TEST_SETTINGS);
        const restored = restoreValuation(prices, TEST_SETTINGS);
        const { currencies } = valuation.currencies;
        const quotes = currencies.flatMap(a => currencies.map(b => valuation.currencies.quote(a, b)));
        const values = [...valuation.itemValues.keys()].map(name => [valuation.getValue(name), restored.getValue(name)]);

        expect(trades).toHaveLength(875);
        expect(currencies).toEqual([
            'Netherite ingot', 'Diamond', 'Emerald', 'Gold ingot', 'Iron ingot', 'Coal', 'Elytra', 'Golden carrot',
            'Lapis lazuli', 'Oak log', 'Paper “bb coin” [loyalty 10]', 'Sand', 'Shulker shell',
        ]);
        expect(valuation.currencies.quote('Diamond', 'Emerald')).toEqual({ via: [], buy: 8.369647280626562, sell: 8.369647280626562, mid: 8.369647280626562, crossed: true });
        expect(valuation.getValue('Sand')).toBe(0.07791512480896119);
        expect(deviations.slice(0, 12).map(deviation => deviation?.text))
            .toEqual(['+29%', '≈+4%', '+44%', '+102%', '0%', '−2%', '≈−1%', '≈+123%', '≈−6%', '+125%', '+406%', '≈+4%']);
        // Digests of everything else: the Deal % of every trade, the price tables, every exchange rate,
        // every item value (built and restored) and the price history's rows
        expect({
            deviations: digest(deviations),
            prices: digest(prices),
            quotes: digest(quotes),
            values: digest(values),
            summary: digest(summarizeMarket(trades, TEST_SETTINGS, { minShops: 2, maxNameLength: 128 })),
        }).toEqual({
            deviations: '0f06ef7a5de7e1e3',
            prices: 'f81db590beb77473',
            quotes: 'd7137c99e4e5f2fb',
            values: '3ac145c428bcd17e',
            summary: '5f2be1cd1b981250',
        });
    });
});
