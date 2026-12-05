import { describe, expect, test } from 'vitest';

import {
    buildPriceIndex, checkTriangles, compareJudgements, decompose, type PricedOffer, quantile, type ShopLocation,
} from './price-index';

/**
 * One independent shop per owner
 * @param shops - Shop locations
 * @returns Number of distinct owners
 */
const countShops = (shops: readonly ShopLocation[]): number => new Set(shops.map(shop => shop.owner)).size;

function offer(item: string, currency: string, price: number, owner: string): PricedOffer {
    return { item, currency, price, shop: { x: 0, y: 64, z: 0, owner } };
}

const rates = new Map([['emerald', 1], ['diamond', 157]]);
const options = { countShops, rates, minShops: 2 };

describe('buildPriceIndex', () => {
    // The golden carrot case: cheap in emeralds, about 20× dearer in diamonds at the exchange rate
    const carrots = [
        offer('golden carrot', 'emerald', 0.5625, 'a'),
        offer('golden carrot', 'emerald', 0.42, 'b'),
        offer('golden carrot', 'emerald', 0.28, 'c'),
        offer('golden carrot', 'diamond', 1 / 64, 'd'),
        offer('golden carrot', 'diamond', 1 / 16, 'e'),
        offer('golden carrot', 'diamond', 1 / 16, 'f'),
    ];

    test('the cheapest trusted currency market is the reference', () => {
        const index = buildPriceIndex(carrots, options).get('golden carrot');
        expect(index?.cheapestMarket).toMatchObject({ currency: 'emerald', median: 0.42, trusted: true });
        expect(index?.markets.map(market => market.currency)).toEqual(['emerald', 'diamond']);
        expect(index?.markets[1]?.value).toBeCloseTo(157 / 16);
    });

    test('judges the 64-for-1-Diamond offer dear, though it is cheap among diamond offers', () => {
        const index = buildPriceIndex(carrots, options).get('golden carrot');
        const diamondMarket = index?.markets.find(market => market.currency === 'diamond');
        const value = 157 / 64;
        expect(value / (diamondMarket?.value ?? 0)).toBeCloseTo(0.25);
        expect(value / (index?.cheapestMarket?.value ?? 0)).toBeGreaterThan(5);
    });

    test('an item in one currency gets that market, so the index equals the same-currency judgement', () => {
        const index = buildPriceIndex([offer('sand', 'emerald', 0.1, 'a'), offer('sand', 'emerald', 0.3, 'b')], options).get('sand');
        expect(index?.cheapestMarket?.median).toBeCloseTo(0.2);
        expect(index?.pooledMedian).toBeCloseTo(0.2);
    });

    test('a market with too few independent shops is not a reference', () => {
        const offers = [offer('elytra', 'emerald', 500, 'a'), offer('elytra', 'diamond', 14, 'b'), offer('elytra', 'diamond', 16, 'c')];
        const index = buildPriceIndex(offers, options).get('elytra');
        expect(index?.cheapestMarket?.currency).toBe('diamond');
        expect(index?.markets[0]).toMatchObject({ currency: 'emerald', trusted: false });
    });

    test('a thin market overall has no pooled index', () => {
        const index = buildPriceIndex([offer('beacon', 'diamond', 30, 'a'), offer('beacon', 'diamond', 40, 'a')], options).get('beacon');
        expect(index?.pooledMedian).toBeUndefined();
        expect(index?.cheapestMarket).toBeUndefined();
    });

    test('offers in a currency without a rate are left out', () => {
        const offers = [offer('bread', 'emerald', 1, 'a'), offer('bread', 'emerald', 1, 'b'), offer('bread', 'wheat', 3, 'c')];
        const index = buildPriceIndex(offers, options).get('bread');
        expect(index?.markets.map(market => market.currency)).toEqual(['emerald']);
        expect(index?.shops).toBe(2);
    });
});

describe('compareJudgements', () => {
    test('flags a good same-currency judgement that the index calls bad', () => {
        expect(compareJudgements(0.25, 5)).toEqual({ flip: true, gap: 20 });
    });

    test('does not flip inside the neutral band', () => {
        expect(compareJudgements(0.95, 1.05).flip).toBe(false);
    });
});

test('decompose splits the index ratio into the offer in its market and the market premium', () => {
    const parts = decompose(2.45, { value: 9.81 }, 0.49);
    expect(parts.withinMarket * parts.premium).toBeCloseTo(2.45 / 0.49);
    expect(parts.premium).toBeCloseTo(20, 0);
});

describe('checkTriangles', () => {
    test('a consistent triangle has factor 1, an inconsistent one shows how far off it is', () => {
        const edges = [
            { from: 'diamond', to: 'emerald', buy: 144, sell: 144, shops: 10 },
            { from: 'emerald', to: 'gold ingot', buy: 2, sell: 2, shops: 3 },
            { from: 'diamond', to: 'gold ingot', buy: 576, sell: 576, shops: 4 },
        ];
        const [check] = checkTriangles(edges);
        expect(check?.path).toEqual(['diamond', 'emerald', 'gold ingot']);
        expect(check?.factor).toBeCloseTo(0.5);
        expect(check?.shops).toBe(3);
        expect(checkTriangles(edges.map(edge => (edge.to === 'gold ingot' && edge.from === 'diamond' ? { ...edge, buy: 288, sell: 288 } : edge)))[0]?.factor).toBeCloseTo(1);
    });
});

test('quantile interpolates between values', () => {
    expect(quantile([4, 1, 3, 2], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
    expect(quantile([], 0.5)).toBeUndefined();
});
