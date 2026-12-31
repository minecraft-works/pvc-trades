/**
 * Unit tests for src/search/deviation-calculator.ts
 */
import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import { createTrade, plainItem, setupTestStores, TEST_SETTINGS } from '../test-fixtures.js';
import type { Item, Trade } from '../types.js';
import { buildValuation } from '../valuation/valuation.js';
import { confidentOnly } from './deviation.js';
import { createDeviationCalculator } from './deviation-calculator.js';

const EMERALD = 'EMERALD';
const DIAMOND = 'DIAMOND';
const GOLDEN_CARROT = 'GOLDEN_CARROT';

// Mock fetch and load block conversions, core blocks and config before tests run
setupTestStores();

let shopCount = 0;

/**
 * A trade at a shop of its own: a new owner, 100 blocks from the previous shop
 * @param gives - Amount and item type the shop gives
 * @param takes - Amount and item type the shop takes, or the exact stack (a renamed item)
 * @returns Processed trade
 */
function offer(gives: readonly [number, string], takes: readonly [number, string] | Item): Trade {
    shopCount++;
    return processTrade(
        {
            resultItem: { type: gives[1], name: '', amount: gives[0] },
            item1: 'type' in takes ? takes : { type: takes[1], name: '', amount: takes[0] },
            stock: 5,
        },
        { shopOwner: `Owner ${String(shopCount)}`, location: `${String(shopCount * 100)}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        []
    );
}

/**
 * The same offer at several shops of their own
 * @param count - Number of shops
 * @param gives - Amount and item type each shop gives
 * @param takes - Amount and item type each shop takes
 * @returns The trades
 */
function offers(count: number, gives: readonly [number, string], takes: readonly [number, string]): Trade[] {
    return Array.from({ length: count }, () => offer(gives, takes));
}

/**
 * A tight diamond rate: three shops sell a diamond for 150 emeralds, three pay 144
 * @returns The exchange offers
 */
const exchangeShops = (): Trade[] => [...offers(3, [1, DIAMOND], [150, EMERALD]), ...offers(3, [144, EMERALD], [1, DIAMOND])];

// One cooked beef sold for `costAmount` of `costType` at (x, 64, 0)
const beefTrade = (costType: string, costAmount: number, x: number): Trade => ({
    ...createTrade(1, costAmount, 'Cooked beef', 1),
    x,
    y: 64,
    resultItem: plainItem('COOKED_BEEF', 1),
    item1: plainItem(costType, costAmount),
});

const calculatorFor = (trades: readonly Trade[]) => createDeviationCalculator(buildValuation(trades, TEST_SETTINGS), TEST_SETTINGS);

describe('same currency', () => {
    test('compares with other listings of the item in the same currency', () => {
        const cheap = beefTrade('GOLD_INGOT', 1, 0);
        const expensive = beefTrade('GOLD_INGOT', 3, 1000);
        const getDeviation = calculatorFor([cheap, expensive]);
        // Reasonable gold price is 1 per beef (50% of stock is at 1); gold is not linked to emeralds, so the graph adds nothing
        expect(getDeviation(cheap)).toMatchObject({ percent: 0, basis: 'market' });
        expect(getDeviation(expensive)).toMatchObject({ percent: 200, basis: 'market' });
        expect(getDeviation(cheap)?.yardstick).toBeUndefined();
    });

    test('gives no deviation for a lone offer the graph knows nothing more about', () => {
        const getDeviation = calculatorFor([beefTrade(EMERALD, 2, 0), beefTrade(EMERALD, 2, 1000)]);
        expect(getDeviation(beefTrade('GOLD_INGOT', 1, 2000))).toBeUndefined();
    });

    test('counts a shulker of emeralds and emerald blocks as one currency', () => {
        const getDeviation = calculatorFor([beefTrade(EMERALD, 2, 0), beefTrade(EMERALD, 2, 1000)]);
        const shulkerTrade: Trade = {
            ...beefTrade(EMERALD, 1, 2000),
            resultItem: { type: 'COOKED_BEEF', name: '', amount: 64 },
            resultAmount: 64,
            item1: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 28x EMERALD', '- 4x EMERALD_BLOCK'] },
        };
        // 28 + 4×9 = 64 emeralds for 64 beef that usually cost 2 emeralds each
        expect(getDeviation(shulkerTrade)).toMatchObject({ percent: -50, basis: 'market' });
    });

    test('paying with a block or with its base gives the same Deal %', () => {
        const inDiamonds = offer([64, 'GUNPOWDER'], [9, DIAMOND]);
        const inBlock = offer([64, 'GUNPOWDER'], [1, 'DIAMOND_BLOCK']);
        const expensive = offer([64, 'GUNPOWDER'], [18, DIAMOND]);
        const getDeviation = calculatorFor([inDiamonds, inBlock, expensive, offer([64, 'GUNPOWDER'], [1, 'DIAMOND_BLOCK']), offer([64, 'GUNPOWDER'], [10, DIAMOND])]);
        // One market of 9, 9, 9, 10 and 18 diamonds: the median is 9
        expect(getDeviation(inDiamonds)).toMatchObject({ percent: 0, basis: 'market' });
        expect(getDeviation(inBlock)).toMatchObject({ percent: 0, basis: 'market' });
        expect(getDeviation(expensive)).toMatchObject({ percent: 100, text: '+100%' });
    });
});

describe('across currencies (ADR-037)', () => {
    test('judges a diamond offer against the clearly cheaper emerald shops', () => {
        // Emerald shops: 0.5625 em a carrot; diamond shops: 1/16 diamond ≈ 9.2 em a carrot
        const cheapAmongDiamondShops = offer([64, GOLDEN_CARROT], [1, DIAMOND]);
        const emeraldOffer = offer([16, GOLDEN_CARROT], [9, EMERALD]);
        const getDeviation = calculatorFor([
            ...exchangeShops(),
            ...offers(2, [16, GOLDEN_CARROT], [9, EMERALD]),
            emeraldOffer,
            ...offers(3, [16, GOLDEN_CARROT], [1, DIAMOND]),
            cheapAmongDiamondShops,
        ]);

        // 1/64 diamond ≈ 2.3 em a carrot, about 4× the emerald shops' price
        const deviation = getDeviation(cheapAmongDiamondShops);
        expect(deviation).toMatchObject({ basis: 'market', isGood: false, yardstick: { currency: 'emerald' } });
        expect(deviation?.percent).toBeGreaterThan(250);
        expect(deviation?.yardstick?.gap).toBeGreaterThan(5);
        // The emerald offer is in the cheapest market: judged there, nudged a little by the graph
        expect(getDeviation(emeraldOffer)).toMatchObject({ basis: 'market' });
        expect(Math.abs(getDeviation(emeraldOffer)?.percent ?? 100)).toBeLessThanOrEqual(10);
        expect(getDeviation(emeraldOffer)?.yardstick).toBeUndefined();
    });

    test('works the other way round when the item is cheaper in diamonds', () => {
        // Diamond shops: 1/1728 diamond ≈ 0.085 em a paper; emerald shops: 0.28 em
        const emeraldOffer = offer([64, 'PAPER'], [18, EMERALD]);
        const getDeviation = calculatorFor([
            ...exchangeShops(),
            ...offers(3, [1728, 'PAPER'], [1, DIAMOND]),
            ...offers(2, [64, 'PAPER'], [18, EMERALD]),
            emeraldOffer,
        ]);
        const deviation = getDeviation(emeraldOffer);
        expect(deviation).toMatchObject({ basis: 'market', yardstick: { currency: 'diamond' } });
        expect(deviation?.percent).toBeGreaterThan(150);
    });

    test('keeps the same-currency judgement when the currencies are within ×1.5', () => {
        // Emerald shops: 0.5625 em a carrot; diamond shops: 1/200 diamond ≈ 0.73 em (×1.3)
        const diamondOffer = offer([200, GOLDEN_CARROT], [1, DIAMOND]);
        const getDeviation = calculatorFor([
            ...exchangeShops(),
            ...offers(3, [16, GOLDEN_CARROT], [9, EMERALD]),
            ...offers(2, [200, GOLDEN_CARROT], [1, DIAMOND]),
            diamondOffer,
        ]);
        expect(getDeviation(diamondOffer)).toMatchObject({ basis: 'market' });
        expect(Math.abs(getDeviation(diamondOffer)?.percent ?? 100)).toBeLessThanOrEqual(10);
        expect(getDeviation(diamondOffer)?.yardstick).toBeUndefined();
    });

    test('a yardstick of a single shop makes the judgement an estimate, never a deal', () => {
        // One emerald shop sells carrots for a fraction of the trusted diamond market
        const diamondOffer = offer([16, GOLDEN_CARROT], [1, DIAMOND]);
        const getDeviation = calculatorFor([
            ...exchangeShops(),
            offer([64, GOLDEN_CARROT], [9, EMERALD]),
            ...offers(2, [16, GOLDEN_CARROT], [1, DIAMOND]),
            diamondOffer,
        ]);
        const deviation = getDeviation(diamondOffer);
        expect(deviation).toMatchObject({ basis: 'estimate', yardstick: { currency: 'emerald' } });
        expect(deviation?.text.startsWith('≈+')).toBe(true);
        expect(confidentOnly(getDeviation)(diamondOffer)).toBeUndefined();
    });

    test('an exchange offer is judged among exchange offers, not against goods', () => {
        const dearDiamond = offer([1, DIAMOND], [300, EMERALD]);
        const getDeviation = calculatorFor([...exchangeShops(), dearDiamond]);
        expect(getDeviation(dearDiamond)).toMatchObject({ percent: 100, basis: 'market' });
        expect(getDeviation(dearDiamond)?.yardstick).toBeUndefined();
    });
});

describe('offers that fit no single market', () => {
    test('a two-item cost is estimated in emerald values and is not a deal', () => {
        const twoItemCost: Trade = {
            ...offer([20, 'COOKED_BEEF'], [1, DIAMOND]),
            item2: { type: EMERALD, name: '', amount: 1 },
        };
        const getDeviation = calculatorFor([...exchangeShops(), ...offers(2, [1, 'COOKED_BEEF'], [2, EMERALD])]);
        const deviation = getDeviation(twoItemCost);
        expect(deviation).toMatchObject({ basis: 'estimate' });
        expect(deviation?.text.startsWith('≈')).toBe(true);
        expect(confidentOnly(getDeviation)(twoItemCost)).toBeUndefined();
    });
});

describe('renamed items', () => {
    test('dirt named "Diamond" leaves the Diamond market alone and gets no Deal % from it', () => {
        const diamondShops = offers(3, [64, 'GUNPOWDER'], [2, DIAMOND]);
        // Half the diamond price: a −50% deal if it were paid in diamonds
        const fake = offer([64, 'GUNPOWDER'], { type: 'DIRT', name: 'Diamond', amount: 1 });
        const valuation = buildValuation([...exchangeShops(), ...diamondShops, fake], TEST_SETTINGS);

        // The trade key still reads the cost's own name
        expect(fake.costName).toBe('Diamond');
        const diamondPrices = (trades: readonly Trade[]): readonly number[] | undefined => buildValuation(trades, TEST_SETTINGS).pairPrices.get('gunpowder|diamond')?.map(entry => entry.price);
        expect(valuation.pairPrices.get('gunpowder|diamond')?.map(entry => entry.price)).toEqual(diamondPrices([...exchangeShops(), ...diamondShops]));
        expect(valuation.pairPrices.has('gunpowder|dirt “diamond”')).toBe(true);
        const getDeviation = createDeviationCalculator(valuation, TEST_SETTINGS);
        // Paid in diamonds it would be a −50% deal; on its own it is at most an estimate, never a deal
        expect(getDeviation(fake)?.basis).not.toBe('market');
        expect(confidentOnly(getDeviation)(fake)).toBeUndefined();
    });
});
