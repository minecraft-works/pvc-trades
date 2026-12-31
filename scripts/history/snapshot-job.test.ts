import { describe, expect, test } from 'vitest';

import { processTrade } from '../../src/library.js';
import type { DeviationResult } from '../../src/search/deviation.js';
import { setupTestStores, TEST_SETTINGS } from '../../src/test-fixtures.js';
import type { Recipe, Trade } from '../../src/types.js';
import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import type { D1Client } from './d1-client.js';
import { D1_REQUEST } from './job-constants.js';
import { missingTables, runSnapshot } from './snapshot-job.js';
import { replayingClient, stubClient } from './stub-client.js';

setupTestStores();

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;
const MIGRATIONS = new URL('../../workers/history/migrations', import.meta.url);

function recipe(type: string, cost: string, price: number, stock = 5): Recipe {
    return { resultItem: { type, name: '', amount: 1 }, item1: { type: cost, name: '', amount: price }, stock };
}

// Each recipe sold by two independent shops, the second asking secondPrice (default: the same)
function market(entries: readonly (readonly [string, number, number?])[]): Trade[] {
    return entries.flatMap(([type, price, secondPrice = price]) => [
        processTrade(recipe(type, 'DIAMOND', price), { shopOwner: 'Ann', location: '0, 64, 0', world: 'world', recipes: [] }, []),
        processTrade(recipe(type, 'DIAMOND', secondPrice), { shopOwner: 'Bob', location: '500, 64, 0', world: 'world', recipes: [] }, []),
    ]);
}

// No deviations: the job only needs one per trade, in the trades' order
function noDeviations(trades: readonly Trade[]): (DeviationResult | undefined)[] {
    return Array.from({ length: trades.length });
}

function points(database: D1Stub): Record<string, unknown>[] {
    return database.rows(`SELECT p.item, pt.ts, pt.median, pt.offers FROM price_point pt JOIN pair p ON p.id = pt.pair_id
        ORDER BY pt.ts, p.item`);
}

// Two runs, every batch sent as is or twice, and what the tables hold after them
async function replayedState(replay: boolean): Promise<unknown[]> {
    const database = createD1Stub(MIGRATIONS);
    const client = replay ? replayingClient(stubClient(database)) : stubClient(database);
    await runSnapshot({ client, trades: market([['ELYTRA', 14], ['TRIDENT', 20]]), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS });
    await runSnapshot({ client, trades: market([['ELYTRA', 14, 16]]), now: NOW + HOUR, model: 1, minShops: 2, settings: TEST_SETTINGS });
    return [points(database), database.rows('SELECT * FROM pair ORDER BY id'), database.rows('SELECT * FROM trade_seen ORDER BY key')];
}

describe('runSnapshot', () => {
    test('writes every pair on the first run, then only the changed and vanished ones', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        const first = await runSnapshot({ client, trades: market([['ELYTRA', 14], ['TRIDENT', 20]]), now: NOW + 5000, model: 1, minShops: 2, settings: TEST_SETTINGS });
        const ts = first.ts;

        const second = await runSnapshot({ client, trades: market([['ELYTRA', 14, 12]]), now: NOW + HOUR, model: 1, minShops: 2, settings: TEST_SETTINGS });

        expect(ts % 3600).toBe(0);
        expect(first).toEqual({ ts, pairs: 2, changed: 2, keyframe: true, skipped: false, trades: { appeared: 4, gone: 0, baseline: true, skipped: false, inStock: 4, recorded: 0 } });
        // Bob's Elytra at 12 is another trade than at 14
        expect(second).toEqual({ ts: ts + 3600, pairs: 1, changed: 2, keyframe: false, skipped: false, trades: { appeared: 1, gone: 3, baseline: false, skipped: false, inStock: 2, recorded: 4 } });
        expect(points(database)).toEqual([
            { ts, item: 'elytra', median: 14, offers: 2 },
            { ts, item: 'trident', median: 20, offers: 2 },
            { item: 'elytra', ts: ts + 3600, median: 12, offers: 2 },
            { item: 'trident', ts: ts + 3600, median: null, offers: 0 },
        ]);
        expect(database.rows('SELECT ts, model, trades, pairs, changed FROM snapshot ORDER BY ts')).toEqual([
            { ts, model: 1, trades: 4, pairs: 2, changed: 2 },
            { ts: ts + 3600, model: 1, trades: 2, pairs: 1, changed: 2 },
        ]);
    });

    test('writes nothing when run again in the same hour, even when the market moved', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        const first = await runSnapshot({ client, trades: market([['ELYTRA', 14], ['TRIDENT', 20]]), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS });
        const before = database.rows('SELECT * FROM snapshot');

        const again = await runSnapshot({ client, trades: market([['ELYTRA', 30], ['MACE', 50]]), now: NOW + 1000, model: 1, minShops: 2, settings: TEST_SETTINGS });

        expect(again).toEqual({ ts: first.ts, pairs: 2, changed: 0, keyframe: false, skipped: true, trades: undefined });
        expect(points(database)).toHaveLength(2);
        expect(database.rows('SELECT * FROM snapshot')).toEqual(before);
    });

    test('records the new trades only in the first complete run of an hour', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        await runSnapshot({ client, trades: market([['ELYTRA', 14], ['TRIDENT', 20], ['MACE', 30]]), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS });
        await runSnapshot({ client, trades: market([['ELYTRA', 14], ['TRIDENT', 20], ['SHIELD', 5]]), now: NOW + HOUR, model: 1, minShops: 2, settings: TEST_SETTINGS });
        const before = database.rows('SELECT * FROM trade_seen ORDER BY key');
        database.executed.length = 0;

        // Later that hour MACE is back and TRIDENT gone: that waits for the next hour
        await runSnapshot({ client, trades: market([['ELYTRA', 14], ['MACE', 30], ['SHIELD', 5]]), now: NOW + HOUR + 1000, model: 1, minShops: 2, settings: TEST_SETTINGS });

        expect(database.rows('SELECT * FROM trade_seen ORDER BY key')).toEqual(before);
        expect(database.executed.filter(sql => sql.includes('trade_seen'))).toEqual([]);
    });

    test.each([['the same hour', 1000], ['the next hour', HOUR]])('a run that fails while recording the trades is completed by the next run in %s', async (_when, retryAfter) => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        let failed = false;
        // D1 fails on marking the trades that went, after the new ones were written (the batch went through
        // up to that statement): the snapshot row is not written
        const failing: D1Client = {
            ...client,
            batch: async (statements) => {
                const update = statements.findIndex(statement => statement.sql.startsWith('UPDATE trade_seen'));
                if (update === -1 || failed) { return client.batch(statements); }
                failed = true;
                await client.batch(statements.slice(0, update));
                throw new Error('D1 query failed (HTTP 503)');
            },
        };
        const { ts } = await runSnapshot({ client, trades: market([['ELYTRA', 14], ['TRIDENT', 20], ['MACE', 30]]), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS });
        const next = market([['ELYTRA', 14], ['TRIDENT', 20], ['SHIELD', 5]]);
        await expect(runSnapshot({ client: failing, trades: next, now: NOW + HOUR, model: 1, minShops: 2, settings: TEST_SETTINGS })).rejects.toThrow('503');

        const retry = await runSnapshot({ client, trades: next, now: NOW + HOUR + retryAfter, model: 1, minShops: 2, settings: TEST_SETTINGS });

        const retryTs = ts + (retryAfter === HOUR ? 7200 : 3600);
        expect(retry).toMatchObject({ ts: retryTs, skipped: false, trades: { appeared: 0, gone: 2, baseline: false } });
        expect(database.rows('SELECT first_seen, gone_at, count(*) AS n FROM trade_seen GROUP BY first_seen, gone_at ORDER BY first_seen, gone_at')).toEqual([
            { first_seen: 0, gone_at: null, n: 4 },
            { first_seen: 0, gone_at: retryTs, n: 2 },
            { first_seen: ts + 3600, gone_at: null, n: 2 },
        ]);
    });

    test('completes a run that failed before recording its snapshot, keeping the points written', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS });
        database.exec('DELETE FROM snapshot');

        const again = await runSnapshot({ client, trades: market([['ELYTRA', 16], ['TRIDENT', 20]]), now: NOW + 1000, model: 1, minShops: 2, settings: TEST_SETTINGS });

        expect(again).toMatchObject({ skipped: false, pairs: 2 });
        expect(points(database).map(row => [row['item'], row['median']])).toEqual([['elytra', 14], ['trident', 20]]);
        expect(database.rows('SELECT count(*) AS n FROM snapshot')).toEqual([{ n: 1 }]);
    });

    test('writes a keyframe when the model changes', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS });

        const next = await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW + HOUR, model: 2, minShops: 2, settings: TEST_SETTINGS });

        expect(next).toMatchObject({ changed: 1, keyframe: true });
    });

    test('records the trades only while the database has their table', async () => {
        const database = createD1Stub(MIGRATIONS);

        const result = await runSnapshot({ client: stubClient(database), trades: market([['ELYTRA', 14]]), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS, trackTrades: false });

        expect(result.trades).toBeUndefined();
        expect(database.executed.filter(sql => sql.includes('trade_seen'))).toEqual([]);
    });

    test('sends rows in chunks of 500, a chunk\'s two statements and several chunks per request', async () => {
        const database = createD1Stub(MIGRATIONS);
        const items = Array.from({ length: 1001 }, (_, index) => [`ITEM_${String(index)}`, 1] as const);
        const client = stubClient(database);
        const requests: string[][] = [];

        await runSnapshot({
            client: { ...client, batch: async (statements) => { requests.push(statements.map(statement => statement.sql.slice(0, 60))); return client.batch(statements); } },
            trades: market(items), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS,
        });

        expect(database.executed.filter(sql => sql.includes('INTO price_point'))).toHaveLength(3);
        expect(database.rows('SELECT count(*) AS n FROM price_point')).toEqual([{ n: 1001 }]);
        // Three chunks, each pair then points, in one request; the trades' statements come after
        const pricesRequest = requests.find(request => request.some(sql => sql.includes('INTO price_point')));
        expect(pricesRequest).toHaveLength(6);
        expect(pricesRequest?.filter((_sql, index) => index % 2 === 0).every(sql => sql.includes('INTO pair'))).toBe(true);
    });

    test('a request holds at most the batch limit of statements', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        const sizes: number[] = [];
        // 11 chunks of 500 rows, 2 statements each: 10 + 10 + 2 statements
        const items = Array.from({ length: 500 * (D1_REQUEST.STATEMENTS_PER_BATCH / 2) * 2 + 1 }, (_, index) => [`ITEM_${String(index)}`, 1] as const);

        await runSnapshot({
            client: { ...client, batch: async (statements) => { sizes.push(statements.length); return client.batch(statements); } },
            trades: market(items), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS, trackTrades: false,
        });

        expect(sizes.filter(size => size > D1_REQUEST.STATEMENTS_PER_BATCH)).toEqual([]);
        expect(sizes.slice(0, 2)).toEqual([D1_REQUEST.STATEMENTS_PER_BATCH, D1_REQUEST.STATEMENTS_PER_BATCH]);
        expect(database.rows('SELECT count(*) AS n FROM price_point')).toEqual([{ n: items.length }]);
    });

    test('applying every batch twice, as a retry after a lost answer does, changes nothing', async () => {
        expect(await replayedState(true)).toEqual(await replayedState(false));
    });

    test('fails without writing when more rows changed than allowed', async () => {
        const database = createD1Stub(MIGRATIONS);

        await expect(runSnapshot({ client: stubClient(database), trades: market([['ELYTRA', 14], ['TRIDENT', 20]]), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS, maxRows: 1 }))
            .rejects.toThrow('2 changed rows exceed the limit of 1');
        expect(database.rows('SELECT count(*) AS n FROM snapshot')).toEqual([{ n: 0 }]);
    });

    test('reads the latest rows pair by pair, without scanning every price point', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS });
        database.executed.length = 0;

        await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW + HOUR, model: 1, minShops: 2, settings: TEST_SETTINGS });

        const previous = database.executed.find(sql => sql.includes('FROM pair p'));
        const plan = database.rows(`EXPLAIN QUERY PLAN ${previous ?? ''}`).map(row => String(row['detail']));
        expect(plan.some(detail => detail.startsWith('SCAN p'))).toBe(true);
        expect(plan.filter(detail => /^SCAN (?:pt|price_point)\b/.test(detail))).toEqual([]);
    });
});

describe('shop deals', () => {
    test('records the shop deals of the first complete run of an hour, when given the deviations', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        const trades = market([['ELYTRA', 14]]);
        const first = await runSnapshot({ client, trades, deviations: noDeviations(trades), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS });

        const moved = market([['ELYTRA', 30]]);
        await runSnapshot({ client, trades: moved, deviations: noDeviations(moved), now: NOW + 1000, model: 1, minShops: 2, settings: TEST_SETTINGS });

        const [row] = database.rows('SELECT ts, body FROM shop_deals');
        expect(row?.['ts']).toBe(first.ts);
        const body: unknown = JSON.parse(String(row?.['body']));
        expect(body).toMatchObject({ v: 1, at: first.ts, shops: [{ owner: 'Ann', offers: [{ item: 'Elytra', costs: [{ name: 'Diamond', amount: 14 }] }] }, { owner: 'Bob' }] });
    });

    test('records no shop deals without the deviations (the database lacks their table)', async () => {
        const database = createD1Stub(MIGRATIONS);

        await runSnapshot({ client: stubClient(database), trades: market([['ELYTRA', 14]]), now: NOW, model: 1, minShops: 2, settings: TEST_SETTINGS });

        expect(database.executed.filter(sql => sql.includes('shop_deals'))).toEqual([]);
    });
});

describe('missingTables', () => {
    test('names the tables a database without the migrations lacks, and none after them', async () => {
        // This directory has no .sql files: an empty database, as before "Deploy Workers" ran
        const empty = createD1Stub(new URL('.', import.meta.url));
        await expect(missingTables(stubClient(empty))).resolves.toEqual(['pair', 'price_point', 'snapshot', 'trade_seen', 'shop_deals', 'market_prices', 'rate_point']);

        await expect(missingTables(stubClient(createD1Stub(MIGRATIONS)))).resolves.toEqual([]);
    });
});
