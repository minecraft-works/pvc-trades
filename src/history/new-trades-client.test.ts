import { afterEach, describe, expect, test, vi } from 'vitest';

import type { VisibilitySource } from '../polling/visibility-poller.js';
import { fetchNewTrades, startNewTradeUpdates } from './new-trades-client.js';

const BASE = 'https://pvc-history.test/';
const HOUR = 3600;
/** A snapshot time, unix seconds */
const SNAPSHOT = 1_800_000_000 - (1_800_000_000 % HOUR);
const MINUTE_MS = 60_000;

const visible: VisibilitySource = { visibilityState: 'visible', addEventListener: () => { /* Always visible */ }, removeEventListener: () => { /* Always visible */ } };

function answer(body: unknown, status = 200): Promise<Response> {
    return Promise.resolve(Response.json(body, { status }));
}

describe('fetchNewTrades', () => {
    test('revalidates /new-trades and returns the keys of its snapshot', async () => {
        const send = vi.fn<typeof fetch>(() => answer({ since: SNAPSHOT - 24 * HOUR, to: SNAPSHOT, keys: ['a', 'b'] }));

        const result = await fetchNewTrades(BASE, send);

        expect(send).toHaveBeenCalledWith('https://pvc-history.test/new-trades', { cache: 'no-cache' });
        expect(result).toEqual({ to: SNAPSHOT, keys: ['a', 'b'], serverTime: undefined });
    });

    test('returns undefined on errors and invalid answers', async () => {
        expect(await fetchNewTrades(BASE, () => answer({ error: 'down' }, 503))).toBeUndefined();
        expect(await fetchNewTrades(BASE, () => answer({ to: SNAPSHOT, keys: [1] }))).toBeUndefined();
        expect(await fetchNewTrades(BASE, () => Promise.reject(new TypeError('offline')))).toBeUndefined();
    });
});

describe('startNewTradeUpdates', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    test('passes on the keys of each new snapshot, and drops them once the snapshot job has stopped for hours', async () => {
        vi.useFakeTimers({ now: (SNAPSHOT + 30 * 60) * 1000 });
        let body: unknown = { to: SNAPSHOT, keys: ['a'] };
        const changes: (readonly string[] | undefined)[] = [];

        const poller = startNewTradeUpdates({ baseUrl: BASE, fetch: () => answer(body), document: visible, onChange: (update) => { changes.push(update?.keys); } });
        await vi.advanceTimersByTimeAsync(0);
        expect(changes).toEqual([['a']]);

        // The next snapshot is in at 1:22
        body = { to: SNAPSHOT + HOUR, keys: ['a', 'b'] };
        await vi.advanceTimersByTimeAsync(53 * MINUTE_MS);
        expect(changes).toEqual([['a'], ['a', 'b']]);

        // The job stops: six hours after its last snapshot the app goes back to its own comparison
        body = { error: 'down' };
        await vi.advanceTimersByTimeAsync(5 * 60 * MINUTE_MS);
        expect(changes).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(40 * MINUTE_MS);
        expect(changes.at(-1)).toBeUndefined();
        poller.stop();
    });

    test('ignores an empty history and a failing Worker', async () => {
        vi.useFakeTimers({ now: SNAPSHOT * 1000 });
        const changes: unknown[] = [];

        const empty = startNewTradeUpdates({ baseUrl: BASE, fetch: () => answer({ since: 0, to: 0, keys: [] }), document: visible, onChange: (keys) => { changes.push(keys); } });
        const failing = startNewTradeUpdates({ baseUrl: BASE, fetch: () => answer({}, 503), document: visible, onChange: (keys) => { changes.push(keys); } });
        await vi.advanceTimersByTimeAsync(0);

        expect(changes).toEqual([]);
        empty.stop();
        failing.stop();
    });

    test('covers the trades the app saw appear up to an hour before the snapshot, on the server\'s clock', async () => {
        // The client's clock is two hours behind the server's
        const skew = 120 * MINUTE_MS;
        vi.useFakeTimers({ now: (SNAPSHOT + 30 * 60) * 1000 - skew });
        const send = (): Promise<Response> => Promise.resolve(Response.json({ to: SNAPSHOT, keys: ['a'] }, { headers: { Date: new Date(Date.now() + skew).toUTCString() } }));
        const covered: number[] = [];

        const poller = startNewTradeUpdates({ baseUrl: BASE, fetch: send, document: visible, onChange: (update) => { if (update) { covered.push(update.coveredBefore); } } });
        await vi.advanceTimersByTimeAsync(0);

        expect(covered).toEqual([(SNAPSHOT - HOUR) * 1000 - skew]);
        poller.stop();
    });
});
