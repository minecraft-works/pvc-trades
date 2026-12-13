import { describe, expect, test } from 'vitest';

import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import { loadTrends, trendPercent } from './trends.js';

const HOUR = 3600;
const DAY = 24 * HOUR;

interface Point { readonly ts: number; readonly min: number | undefined; readonly shops?: number }

/**
 * A history database
 * @param snapshots - Snapshot times
 * @param pairs - Points per pair key `item|currency`
 * @returns The database
 */
function history(snapshots: readonly number[], pairs: Readonly<Record<string, readonly Point[]>>): D1Stub {
    const database = createD1Stub(new URL('migrations', import.meta.url));
    for (const ts of snapshots) {
        database.exec(`INSERT INTO snapshot (ts, model, trades, pairs, changed) VALUES (${String(ts)}, 1, 0, 0, 0)`);
    }
    for (const [index, [key, points]] of Object.entries(pairs).entries()) {
        const [item, currency] = key.split('|', 2);
        database.exec(`INSERT INTO pair (id, item, currency) VALUES (${String(index + 1)}, '${item ?? ''}', '${currency ?? ''}')`);
        for (const { ts, min, shops = 2 } of points) {
            const price = min === undefined ? 'NULL' : String(min);
            database.exec(`INSERT INTO price_point (pair_id, ts, median, min, offers, shops)
                VALUES (${String(index + 1)}, ${String(ts)}, ${price}, ${price}, 1, ${String(shops)})`);
        }
    }
    return database;
}

describe('trendPercent', () => {
    test('truncates toward zero to one decimal', () => {
        expect(trendPercent(100, 87.66)).toBe(-12.3);
        expect(trendPercent(100, 112.39)).toBe(12.3);
        expect(trendPercent(3, 2.9)).toBe(-3.3);
    });

    test('sends no change as 0, never -0', () => {
        expect(Object.is(trendPercent(100, 99.99), 0)).toBe(true);
        expect(Object.is(trendPercent(100, 100), 0)).toBe(true);
    });
});

describe('loadTrends', () => {
    test('is empty without a snapshot, without reading the database', async () => {
        const database = history([], {});
        expect(await loadTrends(database, { to: 0, start: 0 })).toEqual({ from: 0, to: 0, since: 0, trends: {}, windows: { '24h': {}, '7d': {} } });
        expect(database.executed).toEqual([]);
    });

    test('sends the last hour\'s real moves of pairs with enough shops', async () => {
        const to = 20_000 * DAY;
        const database = history([to - HOUR, to], {
            'elytra|diamond': [{ ts: to - 2 * HOUR, min: 100 }, { ts: to, min: 80 }],
            'sand|emerald': [{ ts: to - 2 * HOUR, min: 100 }, { ts: to, min: 102 }],
            'tnt|diamond': [{ ts: to - 2 * HOUR, min: 10 }, { ts: to, min: 20, shops: 1 }],
            'dirt|emerald': [{ ts: to - 2 * HOUR, min: 10 }],
            'gone|diamond': [{ ts: to - 2 * HOUR, min: 10 }, { ts: to, min: undefined }],
        });

        const body = await loadTrends(database, { to, start: to - 2 * HOUR });

        expect(body).toEqual({ to, from: to - HOUR, since: to - 2 * HOUR, trends: { 'elytra|diamond': -20 }, windows: { '24h': {}, '7d': {} } });
    });

    test('has no hourly trends when the previous snapshot is over two hours old or of another model', async () => {
        const to = 20_001 * DAY;
        const pairs = { 'elytra|diamond': [{ ts: to - 4 * HOUR, min: 100 }, { ts: to, min: 50 }] };
        const late = await loadTrends(history([to - 3 * HOUR, to], pairs), { to, start: to - 4 * HOUR });
        const otherModel = await loadTrends(history([to - HOUR, to], pairs), { to, start: to });

        expect(late.from).toBe(to - 3 * HOUR);
        expect(late.trends).toEqual({});
        expect(otherModel.from).toBe(0);
        expect(otherModel.trends).toEqual({});
    });

    test('fills the 24-hour and 7-day windows only once the model is that old', async () => {
        const to = 20_002 * DAY;
        const pairs = { 'elytra|diamond': [{ ts: to - 8 * DAY, min: 100 }, { ts: to - 2 * DAY, min: 200 }, { ts: to, min: 150 }] };

        const old = await loadTrends(history([to - HOUR, to], pairs), { to, start: to - 8 * DAY });
        const young = await loadTrends(history([to - HOUR, to], pairs), { to, start: to - 3 * DAY });

        expect(old.windows).toEqual({ '24h': { 'elytra|diamond': -25 }, '7d': { 'elytra|diamond': 50 } });
        expect(young.windows).toEqual({ '24h': { 'elytra|diamond': -25 }, '7d': {} });
    });

    test('answers a repeat for the same snapshot without reading the database again', async () => {
        const to = 20_003 * DAY;
        const database = history([to - HOUR, to], { 'elytra|diamond': [{ ts: to - HOUR, min: 100 }, { ts: to, min: 90 }] });
        const first = await loadTrends(database, { to, start: to - HOUR });
        const reads = database.executed.length;

        expect(await loadTrends(database, { to, start: to - HOUR })).toBe(first);
        expect(database.executed).toHaveLength(reads);
    });
});
