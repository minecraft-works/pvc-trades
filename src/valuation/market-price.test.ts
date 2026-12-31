import { describe, expect, it } from 'vitest';

import {
    blendMarketPrice, EMA_HALF_LIFE_SECONDS, EMA_MAX_AGE_SECONDS, MARKET_PRICES_VERSION,
    reasonablePrice, type SmoothedPriceState, toMarketPricesDocument, updateSmoothedPrices,
} from './market-price.js';
import type { PriceEntry } from './statistics.js';

const entry = (price: number, owner: string, stock?: number, x = 0): PriceEntry => ({
    price, owner, stock, x, y: 64, z: 0,
});

describe('reasonablePrice', () => {
    it('returns undefined for empty input and the sole price for a single entry', () => {
        expect(reasonablePrice([])).toBeUndefined();
        expect(reasonablePrice([entry(16, 'A', 10)])).toBe(16);
    });

    it('weights by stock so a well-stocked cheap shop pulls the price down while a 1-stock shop does not', () => {
        const deepCheap = [
            entry(16, 'FredeFutte', 40),
            entry(16, 'Valeria', 2),
            entry(18, 'IzTr', 9),
            entry(22, 'Wimpa', 77),
            entry(28, 'Thomas', 26),
            entry(32, 'Speed', 41),
            entry(64, 'Bird', 3),
        ];
        const shallowCheap = deepCheap.map(item => (item.owner === 'FredeFutte' ? { ...item, stock: 1 } : item));

        const deepPrice = reasonablePrice(deepCheap);
        const shallowPrice = reasonablePrice(shallowCheap);
        expect(deepPrice).toBeGreaterThanOrEqual(16);
        expect(deepPrice).toBeLessThanOrEqual(18);
        expect(shallowPrice).toBeGreaterThan(19);
        expect(shallowPrice).toBeLessThanOrEqual(22.5);
    });

    it('caps a single owner at 25% so one mega-shop cannot hijack a multi-owner market', () => {
        const entries = [
            entry(10, 'MegaShop', 100_000),
            entry(20, 'B', 10),
            entry(20, 'C', 10),
            entry(20, 'D', 10),
            entry(20, 'E', 10),
        ];
        // MegaShop is capped to 25% of total weight; its midpoint is at 12.5%, so q=20% interpolates toward 20
        const price = reasonablePrice(entries);
        expect(price).toBeGreaterThan(10);
        expect(price).toBeLessThan(20);
    });

    it('handles infinite (admin shop) stock without NaN or monopolising the market', () => {
        const entries = [
            entry(10, 'Admin', Number.POSITIVE_INFINITY),
            entry(20, 'B', 10),
            entry(20, 'C', 10),
            entry(20, 'D', 10),
            entry(20, 'E', 10),
        ];
        const price = reasonablePrice(entries);
        expect(Number.isFinite(price)).toBe(true);
        expect(price).toBeGreaterThan(10);
    });

    it('works when stock is omitted (defaults to 1 per entry)', () => {
        const entries = [
            entry(10, 'A'),
            entry(20, 'B'),
            entry(30, 'C'),
            entry(40, 'D'),
        ];
        expect(reasonablePrice(entries)).toBeCloseTo(13, 1);
    });
});

describe('blendMarketPrice', () => {
    it('returns the available price when only one side is present', () => {
        expect(blendMarketPrice(18, undefined)).toBe(18);
        expect(blendMarketPrice(undefined, 16)).toBe(16);
        expect(blendMarketPrice(undefined, undefined)).toBeUndefined();
    });

    it('blends gently toward live in log space (5% live weight by default)', () => {
        const blended = blendMarketPrice(22, 16);
        expect(blended).toBeCloseTo(Math.exp(0.05 * Math.log(22) + 0.95 * Math.log(16)), 6);
    });
});

describe('updateSmoothedPrices', () => {
    it('initialises new pairs directly to their live price', () => {
        const empty: SmoothedPriceState = { at: 0, entries: {} };
        const next = updateSmoothedPrices(empty, new Map([['playtime|diamond', 144]]), 1_000_000);
        expect(next.at).toBe(1_000_000);
        expect(next.entries['playtime|diamond']).toEqual({ p: 144, t: 1_000_000 });
    });

    it('moves halfway in log space after one half-life (14 days)', () => {
        const start: SmoothedPriceState = {
            at: 1_000_000,
            entries: { 'playtime|diamond': { p: 16, t: 1_000_000 } },
        };
        const afterHalfLife = updateSmoothedPrices(
            start,
            new Map([['playtime|diamond', 22]]),
            1_000_000 + EMA_HALF_LIFE_SECONDS
        );
        expect(afterHalfLife.entries['playtime|diamond']?.p).toBeCloseTo(Math.sqrt(16 * 22), 2);
    });

    it('barely moves after a 1-hour buyout spike', () => {
        const start: SmoothedPriceState = {
            at: 1_000_000,
            entries: { 'playtime|diamond': { p: 16, t: 1_000_000 } },
        };
        const afterHour = updateSmoothedPrices(start, new Map([['playtime|diamond', 22]]), 1_000_000 + 3600);
        expect(afterHour.entries['playtime|diamond']?.p).toBeLessThan(16.05);
    });

    it('keeps absent pairs for 30 days and drops them afterward', () => {
        const start: SmoothedPriceState = {
            at: 1_000_000,
            entries: { 'playtime|diamond': { p: 16, t: 1_000_000 } },
        };
        const within = updateSmoothedPrices(start, new Map(), 1_000_000 + EMA_MAX_AGE_SECONDS);
        expect(within.entries['playtime|diamond']).toBeDefined();

        const expired = updateSmoothedPrices(start, new Map(), 1_000_000 + EMA_MAX_AGE_SECONDS + 1);
        expect(expired.entries['playtime|diamond']).toBeUndefined();
    });

    it('projects to the compact public document', () => {
        const state: SmoothedPriceState = {
            at: 1_000_000,
            entries: { 'playtime|diamond': { p: 16.1, t: 1_000_000 } },
        };
        expect(toMarketPricesDocument(state)).toEqual({
            v: MARKET_PRICES_VERSION,
            at: 1_000_000,
            prices: { 'playtime|diamond': 16.1 },
        });
    });
});
