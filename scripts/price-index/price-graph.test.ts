import { describe, expect, test } from 'vitest';

import { connectedTo, fitCurrencySlopes, fitMarketReferences, fitPotentials, type MarketObservation, type PriceEdge } from './price-graph';

function edge(result: string, cost: string, price: number, weight = 1): PriceEdge {
    return { result, cost, weight, logPrice: Math.log(price) };
}

function market(result: string, cost: string, price: number, shops: number): MarketObservation {
    return { result, cost, shops, logPrice: Math.log(price) };
}

describe('fitPotentials', () => {
    test('recovers consistent prices through chains (an item priced only in diamonds gets an emerald value)', () => {
        const values = fitPotentials([edge('diamond', 'emerald', 150, 5), edge('elytra', 'diamond', 14)], { anchor: 'emerald' });
        expect(Math.exp(values.get('diamond') ?? 0)).toBeCloseTo(150);
        expect(Math.exp(values.get('elytra') ?? 0)).toBeCloseTo(2100);
    });

    test('CPD: the currency level is the weighted compromise of the goods priced in both currencies', () => {
        const edges = [
            edge('bread', 'emerald', 1), edge('bread', 'diamond', 1 / 40),
            edge('sand', 'emerald', 0.1), edge('sand', 'diamond', 1 / 400),
            edge('cake', 'emerald', 4), edge('cake', 'diamond', 1 / 5),
        ];
        // Goods imply 40, 40 and 20 emeralds per diamond: the least-squares level is their geometric mean
        expect(Math.exp(fitPotentials(edges, { anchor: 'emerald' }).get('diamond') ?? 0)).toBeCloseTo(Math.cbrt(40 * 40 * 20), 4);
    });

    test('nodes not connected to the anchor get no value', () => {
        const values = fitPotentials([edge('bread', 'emerald', 1), edge('wool', 'coin', 2)], { anchor: 'emerald' });
        expect(values.has('wool')).toBe(false);
        expect(connectedTo([edge('bread', 'emerald', 1), edge('wool', 'coin', 2)], 'emerald')).toEqual(new Set(['emerald', 'bread']));
    });
});

describe('fitMarketReferences', () => {
    // Sand and cake set Diamond's goods level at 40 em; one diamond shop asks 4× that for bread
    const thinBread = market('bread', 'diamond', 1 / 10, 1);
    const emeraldBread = market('bread', 'emerald', 1, 9);
    const markets = [
        market('sand', 'emerald', 0.1, 9), market('sand', 'diamond', 1 / 400, 9),
        market('cake', 'emerald', 4, 9), market('cake', 'diamond', 1 / 10, 9),
        emeraldBread, thinBread,
    ];

    test('a one-shop market leans on the graph, a big one keeps its own median', () => {
        const references = fitMarketReferences(markets, { anchor: 'emerald', shrinkage: 1 });
        const thin = references.get(thinBread);
        expect(thin?.ownWeight).toBe(0.5);
        expect(Math.exp(thin?.logReference ?? 0)).toBeGreaterThan(1 / 40);
        expect(Math.exp(thin?.logReference ?? 0)).toBeLessThan(1 / 10);
        expect(references.get(emeraldBread)?.ownWeight).toBeCloseTo(0.9);
    });

    test('without shrinkage every market is its own median', () => {
        const references = fitMarketReferences(markets, { anchor: 'emerald', shrinkage: 1e-9 });
        expect(Math.exp(references.get(thinBread)?.logReference ?? 0)).toBeCloseTo(1 / 10);
    });
});

describe('fitCurrencySlopes', () => {
    test('finds a compressed currency: cheap goods relatively dear, dear goods relatively cheap', () => {
        const values = [0.1, 0.5, 1, 5, 10, 50, 100, 500, 1000, 5000];
        // log price in diamonds = −3 + 0.5 × log value
        const edges = values.flatMap((value, i) => [
            edge(`good ${String(i)}`, 'emerald', value),
            edge(`good ${String(i)}`, 'diamond', Math.exp(-3 + 0.5 * Math.log(value))),
        ]);
        const fit = fitCurrencySlopes(edges, { anchor: 'emerald', minItemsForSlope: 5, slopeBounds: [0.1, 2] });
        expect(fit.currencies.get('diamond')?.slope).toBeCloseTo(0.5, 2);
        expect(fit.currencies.get('diamond')?.intercept).toBeCloseTo(-3, 2);
        expect(Math.exp(fit.items.get('good 4') ?? 0)).toBeCloseTo(10, 1);
    });
});
