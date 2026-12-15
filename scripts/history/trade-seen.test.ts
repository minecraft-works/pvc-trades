import { describe, expect, test } from 'vitest';

import { HISTORY_SNAPSHOT } from '../../src/constants/history-snapshot.js';
import { processShopPayload } from '../../src/data-loader/shop-pipeline.js';
import { processTrade } from '../../src/library.js';
import { setupTestStores, TEST_SETTINGS } from '../../src/test-fixtures.js';
import type { Trade } from '../../src/types.js';
import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import type { D1Client } from './d1-client.js';
import { D1_REQUEST } from './job-constants.js';
import { replayingClient, stubClient } from './stub-client.js';
import { recordTrades } from './trade-seen.js';

setupTestStores();

const HOUR = 3600;
const T0 = 1_800_000_000 - (1_800_000_000 % HOUR);
const MIGRATIONS = new URL('../../workers/history/migrations', import.meta.url);

/**
 * A trade at a shop of its own
 * @param n - Shop number
 * @param stock - Stock; 0 is out of stock
 * @returns The processed trade
 */
function trade(n: number, stock = 5): Trade {
    return processTrade(
        { resultItem: { type: 'ELYTRA', name: '', amount: 1 }, item1: { type: 'DIAMOND', name: '', amount: 10 + n }, stock },
        { shopOwner: `Owner ${String(n)}`, location: `${String(n * 100)}, 64, 0`, world: 'world', recipes: [] },
        [],
    );
}

function trades(...numbers: readonly number[]): Trade[] {
    return numbers.map(n => trade(n));
}

/**
 * What the table holds
 * @param database - Database
 * @returns `[first_seen, gone_at]` by shop number
 */
function seen(database: D1Stub): Record<number, unknown[]> {
    const rows = database.rows('SELECT key, first_seen, gone_at FROM trade_seen');
    return Object.fromEntries(rows.map(row => [Number(String(row['key']).split(',', 1)[0]) / 100, [row['first_seen'], row['gone_at']]]));
}

/**
 * A database whose first run (at T0) recorded shops 1 to 4 as baseline
 * @returns The database and a client over it
 */
async function seeded(): Promise<{ database: D1Stub; client: D1Client }> {
    const database = createD1Stub(MIGRATIONS);
    const client = stubClient(database);
    await recordTrades({ client, trades: trades(1, 2, 3, 4), ts: T0, keyframe: false });
    return { database, client };
}

/**
 * Three runs (4 goes, then is back after a day), every batch sent as is or twice
 * @param replay - Send every batch twice
 * @returns The table's rows
 */
async function replayedState(replay: boolean): Promise<Record<string, unknown>[]> {
    const database = createD1Stub(MIGRATIONS);
    const client = replay ? replayingClient(stubClient(database)) : stubClient(database);
    await recordTrades({ client, trades: trades(1, 2, 3, 4), ts: T0, keyframe: false });
    await recordTrades({ client, trades: trades(1, 2, 3, 5), ts: T0 + HOUR, keyframe: false });
    await recordTrades({ client, trades: trades(1, 2, 3, 4, 5), ts: T0 + 25 * HOUR, keyframe: false });
    return database.rows('SELECT key, first_seen, gone_at FROM trade_seen ORDER BY key');
}

describe('recordTrades', () => {
    test('records the trades of the first run as baseline, never new', async () => {
        const database = createD1Stub(MIGRATIONS);

        const result = await recordTrades({ client: stubClient(database), trades: trades(1, 2, 3), ts: T0, keyframe: false });

        expect(result).toEqual({ appeared: 3, gone: 0, baseline: true, skipped: false, inStock: 3, recorded: 0 });
        expect(seen(database)).toEqual({ 1: [0, null], 2: [0, null], 3: [0, null] });
        expect(database.rows('SELECT * FROM trade_seen_state')).toEqual([]);
    });

    test('writes only what appeared and what went', async () => {
        const { database, client } = await seeded();
        database.executed.length = 0;

        const result = await recordTrades({ client, trades: trades(1, 2, 3, 5), ts: T0 + HOUR, keyframe: false });

        expect(result).toEqual({ appeared: 1, gone: 1, baseline: false, skipped: false, inStock: 4, recorded: 4 });
        expect(seen(database)).toEqual({ 1: [0, null], 2: [0, null], 3: [0, null], 4: [0, T0 + HOUR], 5: [T0 + HOUR, null] });
        // Two reads (present keys, unfinished baseline), one upsert and one update
        expect(database.executed).toHaveLength(4);
    });

    test('a trade back within 24 hours keeps its first sighting; after 24 hours or more it is new again', async () => {
        const { database, client } = await seeded();
        await recordTrades({ client, trades: trades(1, 2, 3, 4, 5), ts: T0 + HOUR, keyframe: false });
        // 4 and 5 go
        await recordTrades({ client, trades: trades(1, 2, 3), ts: T0 + 2 * HOUR, keyframe: false });

        // 5 is back after 23 hours, 4 not yet
        await recordTrades({ client, trades: trades(1, 2, 3, 5), ts: T0 + 25 * HOUR, keyframe: false });
        // 4 is back after exactly 24 hours
        await recordTrades({ client, trades: trades(1, 2, 3, 4, 5), ts: T0 + 26 * HOUR, keyframe: false });

        expect(seen(database)).toMatchObject({ 4: [T0 + 26 * HOUR, null], 5: [T0 + HOUR, null] });
    });

    test('only trades in stock count: one that sold out went, a restocked one is back', async () => {
        const { database, client } = await seeded();

        await recordTrades({ client, trades: [...trades(1, 2, 3), trade(4, 0), trade(6, 0)], ts: T0 + HOUR, keyframe: false });
        expect(seen(database)).toEqual({ 1: [0, null], 2: [0, null], 3: [0, null], 4: [0, T0 + HOUR] });

        await recordTrades({ client, trades: trades(1, 2, 3, 4), ts: T0 + 2 * HOUR, keyframe: false });
        expect(seen(database)[4]).toEqual([0, null]);
    });

    test('records a mass appearance (keys that changed) and the trades of a new model as baseline', async () => {
        const { database, client } = await seeded();

        const rekeyed = await recordTrades({ client, trades: trades(1, 5, 6, 7), ts: T0 + HOUR, keyframe: false });
        const model = await recordTrades({ client, trades: trades(1, 5, 6, 7, 8), ts: T0 + 2 * HOUR, keyframe: true });

        expect(rekeyed).toEqual({ appeared: 3, gone: 3, baseline: true, skipped: false, inStock: 4, recorded: 4 });
        expect(model).toMatchObject({ appeared: 1, baseline: true });
        expect(seen(database)).toMatchObject({ 5: [0, null], 8: [0, null] });
    });

    test('writes nothing for a feed with far fewer trades than recorded, nor for a rerun in the same hour', async () => {
        const { database, client } = await seeded();
        database.executed.length = 0;

        const broken = await recordTrades({ client, trades: trades(1), ts: T0 + HOUR, keyframe: false });
        const rerun = await recordTrades({ client, trades: trades(1, 2, 3, 4), ts: T0, keyframe: false });

        expect(broken).toEqual({ appeared: 0, gone: 0, baseline: false, skipped: true, inStock: 1, recorded: 4 });
        expect(rerun).toEqual({ appeared: 0, gone: 0, baseline: false, skipped: false, inStock: 4, recorded: 4 });
        expect(database.executed.filter(sql => !sql.startsWith('SELECT'))).toEqual([]);
    });

    test('accepts a smaller market once it held for three snapshots in a row, and any feed at a model change', async () => {
        const { database, client } = await seeded();
        const shrunk = trades(1);
        // The snapshot job writes a snapshot row after each run, with the trades in stock
        const run = async (ts: number, keyframe = false): Promise<boolean> => {
            const { skipped } = await recordTrades({ client, keyframe, ts, trades: shrunk });
            database.exec(`INSERT INTO snapshot(ts, model, trades, pairs, changed) VALUES (${String(ts)}, 1, ${String(shrunk.length)}, 1, 0)`);
            return skipped;
        };

        expect([await run(T0 + HOUR), await run(T0 + 2 * HOUR), await run(T0 + 3 * HOUR)]).toEqual([true, true, false]);
        expect(seen(database)).toMatchObject({ 2: [0, T0 + 3 * HOUR], 4: [0, T0 + 3 * HOUR] });

        const other = await seeded();
        const atModelChange = await recordTrades({ client: other.client, trades: shrunk, ts: T0 + HOUR, keyframe: true });
        expect(atModelChange).toMatchObject({ skipped: false, gone: 3 });
    });

    test('a baseline that failed part-way is finished as baseline by the next run, not recorded as new', async () => {
        const database = createD1Stub(MIGRATIONS);
        // One chunk more than a batch holds: the second request has the last key
        const many = Array.from({ length: HISTORY_SNAPSHOT.ROWS_PER_STATEMENT * D1_REQUEST.STATEMENTS_PER_BATCH + 1 }, (_, index) => trade(index + 1));
        const healthy = stubClient(database);
        let batches = 0;
        // D1 fails on the second batch: the first one's keys are written
        const failing: D1Client = {
            ...healthy,
            batch: async (statements) => {
                if (++batches === 2) { throw new Error('D1 query failed (HTTP 503)'); }
                return healthy.batch(statements);
            },
        };
        await expect(recordTrades({ client: failing, trades: many, ts: T0, keyframe: false })).rejects.toThrow('503');

        const retry = await recordTrades({ client: healthy, trades: many, ts: T0 + HOUR, keyframe: false });

        expect(retry).toMatchObject({ appeared: 1, baseline: true });
        expect(database.rows('SELECT count(*) AS n FROM trade_seen WHERE first_seen > 0')).toEqual([{ n: 0 }]);
        expect(database.rows('SELECT * FROM trade_seen_state')).toEqual([]);
    });

    test('applying every batch twice, as a retry after a lost answer does, changes nothing', async () => {
        expect(await replayedState(true)).toEqual(await replayedState(false));
    });

    test('sends the keys in chunks, several chunks per request', async () => {
        const database = createD1Stub(MIGRATIONS);
        const many = Array.from({ length: HISTORY_SNAPSHOT.ROWS_PER_STATEMENT * (D1_REQUEST.STATEMENTS_PER_BATCH + 1) }, (_, index) => trade(index + 1));
        const healthy = stubClient(database);
        const sizes: number[] = [];

        await recordTrades({
            client: { ...healthy, batch: async (statements) => { sizes.push(statements.length); return healthy.batch(statements); } },
            trades: many, ts: T0, keyframe: false,
        });

        expect(database.executed.filter(sql => sql.startsWith('INSERT INTO trade_seen('))).toHaveLength(D1_REQUEST.STATEMENTS_PER_BATCH + 1);
        expect(sizes).toEqual([D1_REQUEST.STATEMENTS_PER_BATCH, 1]);
        expect(database.rows('SELECT count(*) AS n FROM trade_seen')).toEqual([{ n: many.length }]);
    });

    test('reads the present keys from the index, not the trades that went', async () => {
        const { database, client } = await seeded();
        database.executed.length = 0;

        await recordTrades({ client, trades: trades(1, 2, 3, 4), ts: T0 + HOUR, keyframe: false });

        const plan = database.rows(`EXPLAIN QUERY PLAN ${database.executed[0] ?? ''}`).map(row => String(row['detail']));
        expect(plan).toEqual(['SCAN trade_seen USING COVERING INDEX trade_seen_present']);
    });

    test('records the keys of the rows: the shop data pipeline\'s keys of the trades in stock', async () => {
        const database = createD1Stub(MIGRATIONS);
        const shop = { shopOwner: 'Ann', location: '10, 64, -20', world: 'world_nether' };
        const payload = JSON.stringify({ data: [{ ...shop, recipes: [
            { resultItem: { type: 'SHULKER_BOX', name: 'Mending', amount: 1, lore: ['Mending book x27'] }, item1: { type: 'DIAMOND', name: '', amount: 8 }, stock: 2 },
            { resultItem: { type: 'ELYTRA', name: '', amount: 1 }, item1: { type: 'DIAMOND', name: '', amount: 9 }, stock: 0 },
            { resultItem: { type: 'DIAMOND_SWORD', name: '', amount: 1, enchant: { sharpness: 5 } }, item1: { type: 'EMERALD', name: '', amount: 30 }, item2: { type: 'DIAMOND', name: '', amount: 1 }, stock: 1 },
        ] }] });
        const processed = processShopPayload(payload, TEST_SETTINGS);
        if (processed.kind !== 'processed') { throw new Error('invalid test payload'); }
        const { trades: pipelineTrades, keys } = processed.data;

        await recordTrades({ client: stubClient(database), trades: pipelineTrades, ts: T0, keyframe: false });

        const recorded = database.rows('SELECT key FROM trade_seen').map(row => String(row['key']));
        const inStock = keys.filter((_, index) => (pipelineTrades[index]?.stock ?? 0) > 0);
        expect(new Set(recorded)).toEqual(new Set(inStock));
        expect(recorded).toHaveLength(2);
    });
});
