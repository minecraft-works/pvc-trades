import { describe, expect, test } from 'vitest';

import { HISTORY_SNAPSHOT } from '../../src/constants.js';
import { processShopPayload } from '../../src/data-loader/shop-pipeline.js';
import { processTrade } from '../../src/library.js';
import { setupTestStores } from '../../src/test-fixtures.js';
import type { Trade } from '../../src/types.js';
import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import type { D1Client } from './d1-client.js';
import { recordTrades } from './trade-seen.js';

setupTestStores();

const HOUR = 3600;
const T0 = 1_800_000_000 - (1_800_000_000 % HOUR);
const MIGRATIONS = new URL('../../workers/history/migrations', import.meta.url);

function stubClient(database: D1Stub): D1Client {
    return {
        query: async (sql, parameters = []) => {
            const { results } = await database.prepare(sql).bind(...parameters).all();
            return results;
        },
    };
}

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

describe('recordTrades', () => {
    test('records the trades of the first run as baseline, never new', async () => {
        const database = createD1Stub(MIGRATIONS);

        const result = await recordTrades({ client: stubClient(database), trades: trades(1, 2, 3), ts: T0, keyframe: false });

        expect(result).toEqual({ appeared: 3, gone: 0, baseline: true, skipped: false });
        expect(seen(database)).toEqual({ 1: [0, null], 2: [0, null], 3: [0, null] });
    });

    test('writes only what appeared and what went', async () => {
        const { database, client } = await seeded();
        database.executed.length = 0;

        const result = await recordTrades({ client, trades: trades(1, 2, 3, 5), ts: T0 + HOUR, keyframe: false });

        expect(result).toEqual({ appeared: 1, gone: 1, baseline: false, skipped: false });
        expect(seen(database)).toEqual({ 1: [0, null], 2: [0, null], 3: [0, null], 4: [0, T0 + HOUR], 5: [T0 + HOUR, null] });
        // One read, one upsert and one update
        expect(database.executed).toHaveLength(3);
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

        expect(rekeyed).toEqual({ appeared: 3, gone: 3, baseline: true, skipped: false });
        expect(model).toMatchObject({ appeared: 1, baseline: true });
        expect(seen(database)).toMatchObject({ 5: [0, null], 8: [0, null] });
    });

    test('writes nothing for a feed with far fewer trades than recorded, nor for a rerun in the same hour', async () => {
        const { database, client } = await seeded();
        database.executed.length = 0;

        const broken = await recordTrades({ client, trades: trades(1), ts: T0 + HOUR, keyframe: false });
        const rerun = await recordTrades({ client, trades: trades(1, 2, 3, 4), ts: T0, keyframe: false });

        expect(broken).toEqual({ appeared: 0, gone: 0, baseline: false, skipped: true });
        expect(rerun).toEqual({ appeared: 0, gone: 0, baseline: false, skipped: false });
        expect(database.executed.filter(sql => !sql.startsWith('SELECT'))).toEqual([]);
    });

    test('sends the keys in chunks', async () => {
        const database = createD1Stub(MIGRATIONS);
        const many = Array.from({ length: HISTORY_SNAPSHOT.ROWS_PER_STATEMENT * 2 + 1 }, (_, index) => trade(index + 1));

        await recordTrades({ client: stubClient(database), trades: many, ts: T0, keyframe: false });

        expect(database.executed.filter(sql => sql.startsWith('INSERT'))).toHaveLength(3);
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
        const processed = processShopPayload(payload, []);
        if (processed.kind !== 'processed') { throw new Error('invalid test payload'); }
        const { trades: pipelineTrades, keys } = processed.data;

        await recordTrades({ client: stubClient(database), trades: pipelineTrades, ts: T0, keyframe: false });

        const recorded = database.rows('SELECT key FROM trade_seen').map(row => String(row['key']));
        const inStock = keys.filter((_, index) => (pipelineTrades[index]?.stock ?? 0) > 0);
        expect(new Set(recorded)).toEqual(new Set(inStock));
        expect(recorded).toHaveLength(2);
    });
});
