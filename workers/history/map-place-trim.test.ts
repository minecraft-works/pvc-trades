import { describe, expect, test } from 'vitest';

import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import { trimPlaces } from './map-place-trim.js';

function placeAll(database: D1Stub, places: readonly { key: string; x: number; reportedAt: number; pending?: number }[]): void {
    for (const { key, x, reportedAt, pending = 0 } of places) {
        database.exec(`INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending)
            VALUES ('${key}', 'overworld', ${String(x)}, 64, 0, 'acc', ${String(reportedAt)}, ${String(pending)})`);
    }
}

function placesOf(database: D1Stub, key: string): number[] {
    return database.rows('SELECT x FROM map_place WHERE key = ? ORDER BY x', key).map(row => Number(row['x']));
}

describe('trimPlaces', () => {
    test('keeps the newest published places of each key reported, and no other key', async () => {
        const database = createD1Stub(new URL('migrations', import.meta.url));
        placeAll(database, [
            { key: 'a', x: 1, reportedAt: 100 },
            { key: 'a', x: 2, reportedAt: 300 },
            { key: 'a', x: 3, reportedAt: 200 },
            { key: 'b', x: 1, reportedAt: 100 },
            { key: 'b', x: 2, reportedAt: 200 },
            { key: 'c', x: 1, reportedAt: 100 },
            { key: 'c', x: 2, reportedAt: 200 },
        ]);

        await database.batch(trimPlaces(database, 2, ['a', 'b', 'a']));
        await database.batch(trimPlaces(database, 1, ['b']));

        expect(placesOf(database, 'a')).toEqual([2, 3]);
        expect(placesOf(database, 'b')).toEqual([2]);
        expect(placesOf(database, 'c')).toEqual([1, 2]);
    });

    test('makes one statement per key, and never trims pending places', async () => {
        const database = createD1Stub(new URL('migrations', import.meta.url));
        placeAll(database, [
            { key: 'a', x: 1, reportedAt: 100, pending: 1 },
            { key: 'a', x: 2, reportedAt: 200 },
            { key: 'a', x: 3, reportedAt: 300 },
        ]);

        const statements = trimPlaces(database, 1, ['a', 'a']);
        await database.batch(statements);

        expect(statements).toHaveLength(1);
        expect(placesOf(database, 'a')).toEqual([1, 3]);
    });
});
