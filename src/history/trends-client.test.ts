import { describe, expect, test, vi } from 'vitest';

import { fetchTrends, toRowTrend } from './trends-client.js';

const BASE = 'https://pvc-history.test/';

function answer(body: unknown, status = 200): Promise<Response> {
    return Promise.resolve(Response.json(body, { status }));
}

describe('toRowTrend', () => {
    test('reads like the trend in the trade details: flat below 3 %, else a whole percentage', () => {
        expect(toRowTrend(-12.3)).toEqual({ direction: 'down', arrow: '▼', label: 'Price down 12 % in 7 days – show price history' });
        expect(toRowTrend(3)).toEqual({ direction: 'up', arrow: '▲', label: 'Price up 3 % in 7 days – show price history' });
        expect(toRowTrend(12.5).label).toBe('Price up 13 % in 7 days – show price history');
        expect(toRowTrend(-2.9)).toEqual({ direction: 'flat', arrow: '▶', label: 'Price steady over 7 days – show price history' });
        expect(toRowTrend(0).direction).toBe('flat');
    });
});

describe('fetchTrends', () => {
    test('requests /trends and keys the arrows by pair', async () => {
        const send = vi.fn<typeof fetch>(() => answer({ to: 100, trends: { 'elytra|diamond': -12.3, 'sand|emerald': 1 } }));

        const trends = await fetchTrends(BASE, send);

        expect(send).toHaveBeenCalledWith('https://pvc-history.test/trends');
        expect(trends?.get('elytra|diamond')?.direction).toBe('down');
        expect(trends?.get('sand|emerald')?.direction).toBe('flat');
        expect(trends?.size).toBe(2);
    });

    test('returns undefined on errors and invalid answers', async () => {
        expect(await fetchTrends(BASE, () => answer({ error: 'down' }, 503))).toBeUndefined();
        expect(await fetchTrends(BASE, () => answer({ trends: { 'elytra|diamond': 'up' } }))).toBeUndefined();
        expect(await fetchTrends(BASE, () => answer({ points: [] }))).toBeUndefined();
        expect(await fetchTrends(BASE, () => Promise.reject(new TypeError('offline')))).toBeUndefined();
    });
});
