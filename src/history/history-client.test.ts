import { describe, expect, test, vi } from 'vitest';

import { fetchHistory } from './history-client.js';

const BASE = 'https://pvc-history.test/';
const NOW = 1_800_000_000_000;

function answer(body: unknown, status = 200): Promise<Response> {
    return Promise.resolve(Response.json(body, { status }));
}

describe('fetchHistory', () => {
    test('requests the pair and window, and turns null medians into gaps', async () => {
        const send = vi.fn<typeof fetch>(() => answer({ from: 10, to: 20, points: [[5, 14, 12, 3, 2], [15, null, null, 0, 0]] }));

        const history = await fetchHistory({ baseUrl: BASE, item: 'diamond sword [sharpness 5]', currency: 'diamond', days: 30, fetch: send, now: NOW });

        expect(send).toHaveBeenCalledWith('https://pvc-history.test/history?item=diamond+sword+%5Bsharpness+5%5D&currency=diamond&days=30');
        expect(history).toEqual({
            from: 10, to: 20,
            points: [{ ts: 5, median: 14, min: 12, offers: 3, shops: 2 }, { ts: 15, median: undefined, min: undefined, offers: 0, shops: 0 }],
        });
    });

    test('fills in the window when the answer has none', async () => {
        const send = vi.fn<typeof fetch>(() => answer({ points: [] }));

        const history = await fetchHistory({ baseUrl: BASE, item: 'empty', currency: 'diamond', days: 7, fetch: send, now: NOW });

        expect(history).toEqual({ from: NOW / 1000 - 7 * 86_400, to: NOW / 1000, points: [] });
    });

    test('reuses an answer for a while', async () => {
        const send = vi.fn<typeof fetch>(() => answer({ points: [] }));
        const options = { baseUrl: BASE, item: 'cached', currency: 'diamond', days: 30, fetch: send };

        await fetchHistory({ ...options, now: NOW });
        await fetchHistory({ ...options, now: NOW + 60_000 });
        await fetchHistory({ ...options, now: NOW + 3_600_000 });

        expect(send).toHaveBeenCalledTimes(2);
    });

    test('names the row trends\' snapshot in the URL, so no cache answers with an older snapshot', async () => {
        const send = vi.fn<typeof fetch>(() => answer({ from: 0, to: 7200, points: [] }));
        send.mockImplementationOnce(() => answer({ from: 0, to: 3600, points: [] }));
        const options = { baseUrl: BASE, item: 'newer', currency: 'diamond', days: 30, fetch: send };

        await fetchHistory({ ...options, now: NOW, snapshot: 3600 });
        const same = await fetchHistory({ ...options, now: NOW + 60_000, snapshot: 3600 });
        const newer = await fetchHistory({ ...options, now: NOW + 120_000, snapshot: 7200 });

        expect(same?.to).toBe(3600);
        expect(newer?.to).toBe(7200);
        expect(send).toHaveBeenCalledTimes(2);
        expect(send).toHaveBeenNthCalledWith(1, 'https://pvc-history.test/history?item=newer&currency=diamond&days=30&at=3600');
        expect(send).toHaveBeenNthCalledWith(2, 'https://pvc-history.test/history?item=newer&currency=diamond&days=30&at=7200');
    });

    test('returns undefined on errors and invalid answers, and retries next time', async () => {
        const options = { baseUrl: BASE, item: 'broken', currency: 'diamond', days: 30, now: NOW };

        expect(await fetchHistory({ ...options, fetch: () => answer({ error: 'down' }, 503) })).toBeUndefined();
        expect(await fetchHistory({ ...options, fetch: () => answer({ points: 'nope' }) })).toBeUndefined();
        expect(await fetchHistory({ ...options, fetch: () => Promise.reject(new TypeError('offline')) })).toBeUndefined();
        expect(await fetchHistory({ ...options, fetch: () => answer({ points: [] }) })).toMatchObject({ points: [] });
    });
});
