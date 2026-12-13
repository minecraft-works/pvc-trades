import { describe, expect, test } from 'vitest';

import { DAY, NOW, pair, RETENTION_RUN, setup, snapshots } from '../../tests/helpers/history-fixtures.js';
import { A, addToGallery, B, C, DAY_MS, insertItemPicture, NOW_MS } from '../../tests/helpers/map-art-fixtures.js';
import { runRetention } from './retention.js';

const OLD = NOW - 800 * DAY;

/**
 * Run the daily retention on seven days in a row, so it cleans every slice of the pairs once
 * @param database - Database
 */
async function runWeek(database: ReturnType<typeof setup>['database']): Promise<void> {
    for (let day = 0; day < 7; day++) {
        await runRetention(database, RETENTION_RUN + day * DAY);
    }
}

describe('the price history retention', () => {
    test('keeps the point that holds at the cutoff, and old snapshots except each model\'s first', async () => {
        const { database } = setup();
        snapshots(database, 0, OLD - DAY, OLD);
        snapshots(database, 1, OLD + DAY, NOW);
        pair(database, 1, 'elytra', 'diamond', [[OLD - DAY, 9, 1], [OLD, 10, 1], [NOW - 100 * DAY, 12, 2], [NOW, 14, 3]]);
        pair(database, 2, 'sand', 'emerald', [[OLD - DAY, 1, 1], [OLD, 2, 1]]);

        await runWeek(database);

        expect(database.rows('SELECT pair_id, ts FROM price_point ORDER BY pair_id, ts')).toEqual([
            { pair_id: 1, ts: OLD },
            { pair_id: 1, ts: NOW - 100 * DAY },
            { pair_id: 1, ts: NOW },
            { pair_id: 2, ts: OLD },
        ]);
        expect(database.rows('SELECT ts FROM snapshot ORDER BY ts').map(row => row['ts'])).toEqual([OLD - DAY, OLD + DAY, NOW]);
    });

    test('reaches every pair in seven days, including the highest id', async () => {
        const { database } = setup();
        snapshots(database, 1, OLD - DAY, NOW);
        for (let id = 1; id <= 7; id++) {
            pair(database, id, `item ${String(id)}`, 'emerald', [[OLD - DAY, 1, 1], [OLD, 2, 1]]);
        }

        await runWeek(database);

        expect(database.rows('SELECT count(*) AS n FROM price_point WHERE ts < ?1', OLD)).toEqual([{ n: 0 }]);
    });

    test('removes the pairs that vanished before the cutoff and never came back, with their points', async () => {
        const { database } = setup();
        snapshots(database, 1, OLD - DAY, NOW);
        pair(database, 1, 'gone', 'emerald', [[OLD - 2 * DAY, 5, 2], [OLD - DAY, null, 0]]);
        pair(database, 2, 'back', 'emerald', [[OLD - 2 * DAY, 5, 2], [OLD - DAY, null, 0], [NOW - DAY, 6, 2]]);
        pair(database, 3, 'stable', 'emerald', [[OLD - DAY, 7, 2]]);
        pair(database, 4, 'vanished lately', 'emerald', [[NOW - 5 * DAY, 8, 2], [NOW - DAY, null, 0]]);
        database.exec('INSERT INTO pair(id, item, currency) VALUES (5, \'orphan\', \'emerald\')');

        await runWeek(database);

        expect(database.rows('SELECT id FROM pair ORDER BY id').map(row => row['id'])).toEqual([2, 3, 4]);
        expect(database.rows('SELECT pair_id, ts FROM price_point ORDER BY pair_id, ts')).toEqual([
            { pair_id: 2, ts: OLD - DAY },
            { pair_id: 2, ts: NOW - DAY },
            { pair_id: 3, ts: OLD - DAY },
            { pair_id: 4, ts: NOW - 5 * DAY },
            { pair_id: 4, ts: NOW - DAY },
        ]);
    });

    test('removes at most 1000 pairs per run', async () => {
        const { database } = setup();
        snapshots(database, 1, OLD - DAY, NOW);
        // 14,000 pairs make slices of 2,000 ids: the first 1,500 vanished long ago, the rest are alive
        database.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 14000)
            INSERT INTO pair(id, item, currency) SELECT i, 'item ' || i, 'emerald' FROM n`);
        database.exec(`INSERT INTO price_point(pair_id, ts, median, min, offers, shops)
            SELECT id, CASE WHEN id <= 1500 THEN ${String(OLD - DAY)} ELSE ${String(NOW)} END,
                CASE WHEN id <= 1500 THEN NULL ELSE 5 END, CASE WHEN id <= 1500 THEN NULL ELSE 5 END,
                CASE WHEN id <= 1500 THEN 0 ELSE 2 END, 2 FROM pair`);

        await runWeek(database);

        expect(database.rows('SELECT count(*) AS n FROM pair WHERE id <= 1500')).toEqual([{ n: 500 }]);
        expect(database.rows('SELECT count(*) AS n FROM pair')).toEqual([{ n: 13_000 }]);
        expect(database.rows('SELECT count(*) AS n FROM price_point')).toEqual([{ n: 13_000 }]);
    });

    test('reads the pairs of its slice by their primary key, never scanning price points', async () => {
        const { database } = setup();
        snapshots(database, 1, OLD - DAY, NOW);
        pair(database, 1, 'gone', 'emerald', [[OLD - DAY, null, 0]]);
        await runRetention(database, RETENTION_RUN);

        const statements = database.executed.filter(sql => sql.startsWith('DELETE FROM price_point WHERE pair_id IN') || sql.startsWith('DELETE FROM pair'));

        expect(statements).toHaveLength(2);
        for (const sql of statements) {
            const plan = database.rows(`EXPLAIN QUERY PLAN ${sql}`).map(row => String(row['detail']));
            expect(plan.filter(detail => /^SCAN (?:latest|price_point)\b/.test(detail))).toEqual([]);
        }
    });

    test('leaves a history younger than two years alone', async () => {
        const { database } = setup();
        snapshots(database, 1, NOW - 100 * DAY, NOW);
        pair(database, 1, 'sand', 'emerald', [[NOW - 100 * DAY, 1, 1], [NOW, 2, 1]]);

        await runRetention(database, RETENTION_RUN);

        expect(database.rows('SELECT count(*) AS n FROM price_point')).toEqual([{ n: 2 }]);
    });
});

describe('the map art retention', () => {
    /** 03:40 UTC on a day after NOW_MS, when the retention runs */
    const RUN_MS = Date.UTC(2027, 0, 15, 3, 40);

    /**
     * Move every row of a table by the time between NOW_MS and the run
     * @param database - Database
     * @param tables - Tables with a `reported_at` column
     */
    function moveToRun(database: ReturnType<typeof setup>['database'], ...tables: readonly string[]): void {
        for (const table of tables) { database.rows(`UPDATE ${table} SET reported_at = reported_at + ?`, RUN_MS - NOW_MS); }
    }

    test('drops pictures nobody reported for 180 days, old pending ones and unused pictures', async () => {
        const { database } = setup();
        insertItemPicture(database, { hash: A, reportedAt: NOW_MS - 181 * DAY_MS });
        insertItemPicture(database, { hash: B, reportedAt: NOW_MS - 179 * DAY_MS });
        insertItemPicture(database, { hash: C, pending: true, reportedAt: NOW_MS - 31 * DAY_MS });
        addToGallery(database, { hash: A, name: 'Old', reportedAt: NOW_MS - 181 * DAY_MS });
        addToGallery(database, { hash: B, name: 'Kept', reportedAt: NOW_MS - 179 * DAY_MS });
        moveToRun(database, 'map_art', 'map_art_pending', 'map_gallery');
        database.rows('UPDATE map_art_index SET dirty = 0');

        await runRetention(database, RUN_MS / 1000);

        expect(database.rows('SELECT hash FROM map_art')).toEqual([{ hash: B }]);
        expect(database.rows('SELECT hash FROM map_art_pending')).toEqual([]);
        expect(database.rows('SELECT hash FROM map_gallery')).toEqual([{ hash: B }]);
        expect(database.rows('SELECT hash FROM map_picture')).toEqual([{ hash: B }]);
        // The stored index lists what was dropped: it is rebuilt (ADR-055)
        expect(database.rows('SELECT dirty FROM map_art_index')).toEqual([{ dirty: 1 }]);
    });

    test('keeps a picture seen in an item frame lately, and drops old places', async () => {
        const { database } = setup();
        addToGallery(database, { hash: A, name: 'Framed', reportedAt: NOW_MS - 300 * DAY_MS });
        addToGallery(database, { hash: B, name: 'Gone', reportedAt: NOW_MS - 300 * DAY_MS });
        for (const [hash, x, reportedAt] of [[A, 10, NOW_MS - 10 * DAY_MS], [A, 500, NOW_MS - 200 * DAY_MS], [B, 10, NOW_MS - 200 * DAY_MS]] as const) {
            database.rows('INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending) VALUES (?, \'overworld\', ?, 64, 0, \'acct\', ?, 0)', hash, x, reportedAt);
        }
        moveToRun(database, 'map_gallery', 'map_place');

        await runRetention(database, RUN_MS / 1000);

        expect(database.rows('SELECT hash FROM map_gallery')).toEqual([{ hash: A }]);
        expect(database.rows('SELECT key, x FROM map_place')).toEqual([{ key: A, x: 10 }]);
    });
});
