import { afterEach, describe, expect, test, vi } from 'vitest';

import type { VisibilitySource } from '../polling/visibility-poller.js';
import { fetchTrends, startTrendUpdates, toRowTrend, type TrendsUpdate } from './trends-client.js';

const BASE = 'https://pvc-history.test/';
const HOUR = 3600;
/** A snapshot time, unix seconds */
const SNAPSHOT = 1_800_000_000 - (1_800_000_000 % HOUR);
const MINUTE_MS = 60_000;

function answer(body: unknown, status = 200): Promise<Response> {
    return Promise.resolve(Response.json(body, { status }));
}

describe('toRowTrend', () => {
    test('shows only real moves, as a whole percentage like the trade details', () => {
        expect(toRowTrend(-12.3)).toEqual({ direction: 'down', percent: 12, text: '▼12%', label: 'Cheapest price down 12 % in the last hour – show price history' });
        expect(toRowTrend(3)).toEqual({ direction: 'up', percent: 3, text: '▲3%', label: 'Cheapest price up 3 % in the last hour – show price history' });
        expect(toRowTrend(12.5)?.text).toBe('▲13%');
        expect(toRowTrend(-2.9)).toBeUndefined();
        expect(toRowTrend(0)).toBeUndefined();
    });
});

describe('fetchTrends', () => {
    test('revalidates /trends and keys the arrows by pair, leaving out steady pairs', async () => {
        const send = vi.fn<typeof fetch>(() => answer({
            from: SNAPSHOT - HOUR, to: SNAPSHOT, trends: { 'elytra|diamond': -12.3, 'sand|emerald': 1 },
            windows: { '24h': { 'elytra|diamond': 20, 'sand|emerald': 2 }, '7d': { 'sand|emerald': -30 } },
        }));

        const update = await fetchTrends(BASE, send);

        expect(send).toHaveBeenCalledWith('https://pvc-history.test/trends', { cache: 'no-cache' });
        expect(update?.to).toBe(SNAPSHOT);
        expect(update?.trends['1h'].get('elytra|diamond')?.text).toBe('▼12%');
        expect(update?.trends['1h'].size).toBe(1);
        expect(update?.trends['24h'].get('elytra|diamond')).toEqual({ direction: 'up', percent: 20, text: '▲20%', label: 'Cheapest price up 20 % in the last 24 hours – show price history' });
        expect(update?.trends['24h'].size).toBe(1);
        expect(update?.trends['7d'].get('sand|emerald')?.label).toBe('Cheapest price down 30 % in the last 7 days – show price history');
    });

    test('takes the last hour alone from a Worker without the longer windows', async () => {
        const update = await fetchTrends(BASE, () => answer({ from: SNAPSHOT - HOUR, to: SNAPSHOT, trends: { 'elytra|diamond': -12.3 } }));

        expect(update?.trends['1h'].size).toBe(1);
        expect(update?.trends['24h'].size).toBe(0);
        expect(update?.trends['7d'].size).toBe(0);
    });

    test('passes on when the history started, if the Worker says (shape 3), but not 0 for an empty history', async () => {
        const body = { from: SNAPSHOT - HOUR, to: SNAPSHOT, trends: {} };

        const young = await fetchTrends(BASE, () => answer({ ...body, since: SNAPSHOT - 5 * HOUR }));

        expect(young?.since).toBe(SNAPSHOT - 5 * HOUR);
        expect(await fetchTrends(BASE, () => answer({ ...body, since: 0 }))).not.toHaveProperty('since');
        expect(await fetchTrends(BASE, () => answer(body))).not.toHaveProperty('since');
        expect(await fetchTrends(BASE, () => answer({ ...body, since: 'yesterday' }))).toBeUndefined();
    });

    test('returns undefined on errors, invalid answers and the 7-day answer of an older Worker', async () => {
        expect(await fetchTrends(BASE, () => answer({ error: 'down' }, 503))).toBeUndefined();
        expect(await fetchTrends(BASE, () => answer({ from: 0, to: 0, trends: { 'elytra|diamond': 'up' } }))).toBeUndefined();
        expect(await fetchTrends(BASE, () => answer({ to: SNAPSHOT, trends: { 'elytra|diamond': -12 } }))).toBeUndefined();
        expect(await fetchTrends(BASE, () => Promise.reject(new TypeError('offline')))).toBeUndefined();
    });
});

const visible: VisibilitySource = { visibilityState: 'visible', addEventListener: () => { /* Always visible */ }, removeEventListener: () => { /* Always visible */ } };

function trendsAt(to: number): unknown {
    return { to, from: to - HOUR, trends: { 'elytra|diamond': -12 } };
}

/**
 * Answer like the Worker from a server whose clock is `skewMs` ahead of the client's
 * @param body - Body
 * @param skewMs - Server time minus client time
 * @returns The answer, with the server's time in its `Date` header
 */
function fromServer(body: unknown, skewMs: number): Promise<Response> {
    return Promise.resolve(Response.json(body, { headers: { Date: new Date(Date.now() + skewMs).toUTCString() } }));
}

describe('startTrendUpdates', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    test('fetches at once, again soon after the next snapshot, backs off while it is late, and drops trends that got too old', async () => {
        vi.useFakeTimers({ now: (SNAPSHOT + 30 * 60) * 1000 });
        let body: unknown = trendsAt(SNAPSHOT);
        const send = vi.fn<typeof fetch>(() => answer(body));
        const changes: (TrendsUpdate | undefined)[] = [];

        const poller = startTrendUpdates({ baseUrl: BASE, fetch: send, document: visible, onChange: (update) => { changes.push(update); } });
        await vi.advanceTimersByTimeAsync(0);
        expect(changes.map(update => update?.to)).toEqual([SNAPSHOT]);

        // The next snapshot (stamped :00, written after :17) is expected at 1:22
        await vi.advanceTimersByTimeAsync(51 * MINUTE_MS);
        expect(send).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(2 * MINUTE_MS);
        expect(send).toHaveBeenCalledTimes(2);
        expect(changes).toHaveLength(1);

        // Unchanged at 1:22: again 10 minutes later
        body = trendsAt(SNAPSHOT + HOUR);
        await vi.advanceTimersByTimeAsync(8 * MINUTE_MS);
        expect(send).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(MINUTE_MS);
        expect(changes.map(update => update?.to)).toEqual([SNAPSHOT, SNAPSHOT + HOUR]);

        // The snapshot job stops at 1:32: the trends are dropped once two hours old, after 3:00
        body = { error: 'down' };
        await vi.advanceTimersByTimeAsync(88 * MINUTE_MS);
        expect(changes).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(MINUTE_MS);
        expect(changes.at(-1)).toBeUndefined();
        expect(changes).toHaveLength(3);
        poller.stop();
    });

    test('with a client clock an hour behind, fetches after the next snapshot and drops old trends by the server\'s clock', async () => {
        const skew = 60 * MINUTE_MS;
        // Server time 0:30
        vi.useFakeTimers({ now: (SNAPSHOT + 30 * 60) * 1000 - skew });
        const send = vi.fn<typeof fetch>(() => fromServer(trendsAt(SNAPSHOT), skew));
        const changes: (TrendsUpdate | undefined)[] = [];

        const poller = startTrendUpdates({ baseUrl: BASE, fetch: send, document: visible, onChange: (update) => { changes.push(update); } });
        await vi.advanceTimersByTimeAsync(0);
        expect(changes.map(update => update?.to)).toEqual([SNAPSHOT]);

        // 1:23 on the server
        await vi.advanceTimersByTimeAsync(53 * MINUTE_MS);
        expect(send).toHaveBeenCalledTimes(2);
        // Past 2:00 on the server: the snapshot job stopped, the arrows go
        await vi.advanceTimersByTimeAsync(39 * MINUTE_MS);
        expect(changes).toEqual([expect.objectContaining({ to: SNAPSHOT }), undefined]);
        poller.stop();
    });

    test('with a client clock 1 h 40 min ahead, still shows the current trends', async () => {
        const skew = -100 * MINUTE_MS;
        vi.useFakeTimers({ now: (SNAPSHOT + 30 * 60) * 1000 - skew });
        const changes: (TrendsUpdate | undefined)[] = [];

        const poller = startTrendUpdates({ baseUrl: BASE, fetch: () => fromServer(trendsAt(SNAPSHOT), skew), document: visible, onChange: (update) => { changes.push(update); } });
        await vi.advanceTimersByTimeAsync(0);

        expect(changes.map(update => update?.to)).toEqual([SNAPSHOT]);
        poller.stop();
    });

    test('never shows trends that are already too old', async () => {
        vi.useFakeTimers({ now: (SNAPSHOT + 3 * HOUR) * 1000 });
        const changes: (TrendsUpdate | undefined)[] = [];

        const poller = startTrendUpdates({ baseUrl: BASE, fetch: () => answer(trendsAt(SNAPSHOT)), document: visible, onChange: (update) => { changes.push(update); } });
        await vi.advanceTimersByTimeAsync(0);

        expect(changes).toEqual([]);
        poller.stop();
    });

    test('reports a fetch that brought nothing, so the app can stop waiting for trends', async () => {
        vi.useFakeTimers({ now: (SNAPSHOT + 30 * 60) * 1000 });
        const onChange = vi.fn<(update: TrendsUpdate | undefined) => void>();
        const onMiss = vi.fn<() => void>();

        const poller = startTrendUpdates({ baseUrl: BASE, fetch: () => answer({ error: 'down' }, 503), document: visible, onChange, onMiss });
        await vi.advanceTimersByTimeAsync(0);

        expect(onMiss).toHaveBeenCalledTimes(1);
        expect(onChange).not.toHaveBeenCalled();
        poller.stop();
    });
});