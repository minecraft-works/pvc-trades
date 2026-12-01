import { describe, expect, test } from 'vitest';

import { processTrade } from '../../src/library.js';
import { setupTestStores } from '../../src/test-fixtures.js';
import type { Recipe, Trade } from '../../src/types.js';
import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import type { D1Client } from './d1-client.js';
import { missingTables, runSnapshot } from './snapshot-job.js';

setupTestStores();

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;
const MIGRATIONS = new URL('../../workers/history/migrations', import.meta.url);

// A D1 client over the stub database, running the job's real SQL
function stubClient(database: D1Stub): D1Client {
    return {
        query: async (sql, parameters = []) => {
            const { results } = await database.prepare(sql).bind(...parameters).all();
            return results;
        },
    };
}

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

function points(database: D1Stub): Record<string, unknown>[] {
    return database.rows(`SELECT p.item, pt.ts, pt.median, pt.offers FROM price_point pt JOIN pair p ON p.id = pt.pair_id
        ORDER BY pt.ts, p.item`);
}

describe('runSnapshot', () => {
    test('writes every pair on the first run, then only the changed and vanished ones', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        const first = await runSnapshot({ client, trades: market([['ELYTRA', 14], ['TRIDENT', 20]]), now: NOW + 5000, model: 1, minShops: 2 });
        const ts = first.ts;

        const second = await runSnapshot({ client, trades: market([['ELYTRA', 14, 16]]), now: NOW + HOUR, model: 1, minShops: 2 });

        expect(ts % 3600).toBe(0);
        expect(first).toEqual({ ts, pairs: 2, changed: 2, keyframe: true, trades: { appeared: 4, gone: 0, baseline: true, skipped: false, inStock: 4, recorded: 0 } });
        // Bob's Elytra at 16 is another trade than at 14
        expect(second).toEqual({ ts: ts + 3600, pairs: 1, changed: 2, keyframe: false, trades: { appeared: 1, gone: 3, baseline: false, skipped: false, inStock: 2, recorded: 4 } });
        expect(points(database)).toEqual([
            { ts, item: 'elytra', median: 14, offers: 2 },
            { ts, item: 'trident', median: 20, offers: 2 },
            { item: 'elytra', ts: ts + 3600, median: 15, offers: 2 },
            { item: 'trident', ts: ts + 3600, median: null, offers: 0 },
        ]);
        expect(database.rows('SELECT ts, model, trades, pairs, changed FROM snapshot ORDER BY ts')).toEqual([
            { ts, model: 1, trades: 4, pairs: 2, changed: 2 },
            { ts: ts + 3600, model: 1, trades: 2, pairs: 1, changed: 2 },
        ]);
    });

    test('writes nothing new when run again in the same hour', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW, model: 1, minShops: 2 });

        const again = await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW + 1000, model: 1, minShops: 2 });

        expect(again.changed).toBe(0);
        expect(points(database)).toHaveLength(1);
    });

    test('writes a keyframe when the model changes', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW, model: 1, minShops: 2 });

        const next = await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW + HOUR, model: 2, minShops: 2 });

        expect(next).toMatchObject({ changed: 1, keyframe: true });
    });

    test('records the trades only while the database has their table', async () => {
        const database = createD1Stub(MIGRATIONS);

        const result = await runSnapshot({ client: stubClient(database), trades: market([['ELYTRA', 14]]), now: NOW, model: 1, minShops: 2, trackTrades: false });

        expect(result.trades).toBeUndefined();
        expect(database.executed.filter(sql => sql.includes('trade_seen'))).toEqual([]);
    });

    test('sends rows in chunks of 500', async () => {
        const database = createD1Stub(MIGRATIONS);
        const items = Array.from({ length: 1001 }, (_, index) => [`ITEM_${String(index)}`, 1] as const);

        await runSnapshot({ client: stubClient(database), trades: market(items), now: NOW, model: 1, minShops: 2 });

        expect(database.executed.filter(sql => sql.includes('INTO price_point'))).toHaveLength(3);
        expect(database.rows('SELECT count(*) AS n FROM price_point')).toEqual([{ n: 1001 }]);
    });

    test('fails without writing when more rows changed than allowed', async () => {
        const database = createD1Stub(MIGRATIONS);

        await expect(runSnapshot({ client: stubClient(database), trades: market([['ELYTRA', 14], ['TRIDENT', 20]]), now: NOW, model: 1, minShops: 2, maxRows: 1 }))
            .rejects.toThrow('2 changed rows exceed the limit of 1');
        expect(database.rows('SELECT count(*) AS n FROM snapshot')).toEqual([{ n: 0 }]);
    });

    test('reads the latest rows pair by pair, without scanning every price point', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = stubClient(database);
        await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW, model: 1, minShops: 2 });
        database.executed.length = 0;

        await runSnapshot({ client, trades: market([['ELYTRA', 14]]), now: NOW + HOUR, model: 1, minShops: 2 });

        const previous = database.executed.find(sql => sql.includes('FROM pair p'));
        const plan = database.rows(`EXPLAIN QUERY PLAN ${previous ?? ''}`).map(row => String(row['detail']));
        expect(plan.some(detail => detail.startsWith('SCAN p'))).toBe(true);
        expect(plan.filter(detail => /^SCAN (?:pt|price_point)\b/.test(detail))).toEqual([]);
    });
});

describe('missingTables', () => {
    test('names the tables a database without the migrations lacks, and none after them', async () => {
        // This directory has no .sql files: an empty database, as before "Deploy Workers" ran
        const empty = createD1Stub(new URL('.', import.meta.url));
        await expect(missingTables(stubClient(empty))).resolves.toEqual(['pair', 'price_point', 'snapshot', 'trade_seen']);

        await expect(missingTables(stubClient(createD1Stub(MIGRATIONS)))).resolves.toEqual([]);
    });
});
