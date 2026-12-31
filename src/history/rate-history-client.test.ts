import { describe, expect, test } from 'vitest';

import { fetchRateHistory, toRateSparklinePoints } from './rate-history-client.js';

describe('fetchRateHistory', () => {
    test('fetches and parses /rate-history and caches within TTL', async () => {
        let calls = 0;
        const stubFetch = (() => {
            calls++;
            return Promise.resolve(Response.json({
                from: 'playtime certificate [efficiency 1]',
                to: 'diamond',
                start: 1000,
                end: 2000,
                points: [[1000, 144, 108], [1500, 150, null]],
            }));
        }) as typeof fetch;

        const first = await fetchRateHistory({
            baseUrl: 'https://pvc-history.test/',
            from: 'playtime certificate [efficiency 1]',
            to: 'diamond',
            days: 30,
            fetch: stubFetch,
            now: 10_000,
        });
        const second = await fetchRateHistory({
            baseUrl: 'https://pvc-history.test/',
            from: 'playtime certificate [efficiency 1]',
            to: 'diamond',
            days: 30,
            fetch: stubFetch,
            now: 20_000,
        });

        expect(calls).toBe(1);
        expect(first).toEqual({
            start: 1000,
            end: 2000,
            points: [
                { ts: 1000, buy: 144, sell: 108 },
                { ts: 1500, buy: 150, sell: undefined },
            ],
        });
        expect(second).toEqual(first);
    });

    test('returns undefined on error without caching the failure', async () => {
        let calls = 0;
        const failingFetch = (() => {
            calls++;
            return Promise.resolve(new Response('err', { status: 500 }));
        }) as typeof fetch;

        const options = { baseUrl: 'https://pvc-history.test/', from: 'a', to: 'b', days: 30, fetch: failingFetch, now: 1000 };
        await expect(fetchRateHistory(options)).resolves.toBeUndefined();
        await expect(fetchRateHistory(options)).resolves.toBeUndefined();
        expect(calls).toBe(2);
    });
});

describe('toRateSparklinePoints', () => {
    test('selects buy or sell side and applies display scale', () => {
        const raw = [
            { ts: 100, buy: 144, sell: 108 },
            { ts: 200, buy: 162, sell: undefined },
        ];
        expect(toRateSparklinePoints(raw, 'buy', 1 / 9)).toEqual([
            { ts: 100, median: 16, min: undefined, offers: 0, shops: 0 },
            { ts: 200, median: 18, min: undefined, offers: 0, shops: 0 },
        ]);
        expect(toRateSparklinePoints(raw, 'sell', 1 / 9)).toEqual([
            { ts: 100, median: 12, min: undefined, offers: 0, shops: 0 },
            { ts: 200, median: undefined, min: undefined, offers: 0, shops: 0 },
        ]);
    });
});
