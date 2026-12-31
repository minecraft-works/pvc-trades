import { describe, expect, test } from 'vitest';

import { fetchMarketPrices, parseMarketPricesDocument } from './market-prices-fetch.js';

describe('parseMarketPricesDocument', () => {
    test('extracts positive finite prices and skips invalid entries', () => {
        const map = parseMarketPricesDocument({
            v: 1,
            at: 1_800_000_000,
            prices: { 'a|b': 16.1, 'bad|zero': 0, 'bad|neg': -5, 'bad|str': '10' },
        });
        expect(map).toEqual(new Map([['a|b', 16.1]]));
    });

    test('returns undefined for empty or malformed payloads', () => {
        expect(parseMarketPricesDocument(undefined)).toBeUndefined();
        expect(parseMarketPricesDocument({ v: 1, at: 0, prices: {} })).toBeUndefined();
    });
});

describe('fetchMarketPrices', () => {
    test('returns undefined when historyUrl is unset', async () => {
        await expect(fetchMarketPrices(undefined)).resolves.toBeUndefined();
    });

    test('fetches and parses /market-prices from historyUrl', async () => {
        let requestedUrl = '';
        const stubFetch = (url: string): Promise<Response> => {
            requestedUrl = url;
            return Promise.resolve(Response.json({ v: 1, at: 100, prices: { 'diamond|emerald': 180 } }));
        };
        const result = await fetchMarketPrices('https://pvc-history.test/', stubFetch);
        expect(requestedUrl).toBe('https://pvc-history.test/market-prices');
        expect(result).toEqual(new Map([['diamond|emerald', 180]]));
    });

    test('returns undefined on HTTP error or network failure without throwing', async () => {
        await expect(fetchMarketPrices('https://pvc-history.test', () => Promise.resolve(new Response('err', { status: 500 })))).resolves.toBeUndefined();
        await expect(fetchMarketPrices('https://pvc-history.test', () => Promise.reject(new Error('offline')))).resolves.toBeUndefined();
    });
});
