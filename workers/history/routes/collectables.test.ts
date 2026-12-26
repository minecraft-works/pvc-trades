import { beforeEach, describe, expect, test } from 'vitest';

import { createD1Stub, type D1Stub } from '../../../tests/helpers/d1-stub.js';
import worker from '../index.js';

let database: D1Stub;

beforeEach(() => {
    database = createD1Stub(new URL('../migrations', import.meta.url));
});

function get(path: string): Promise<Response> {
    return worker.fetch(new Request(`https://pvc-history.test${path}`), { DB: database, ALLOWED_ORIGINS: '' });
}

function insert(key: string, values: { readonly name: string; readonly lore?: string; readonly last: number; readonly pending?: number }): void {
    database.exec(`INSERT INTO collectable (key, type, name, lore, enchant, account, first_at, last_at, pending)
        VALUES ('${key}', 'PAPER', '${values.name}', '${values.lore ?? '[]'}', '{}', 'a', 1, ${String(values.last)}, ${String(values.pending ?? 0)})`);
}

describe('GET /collectables', () => {
    test('the published items, newest first, with their published places; cached for ten minutes', async () => {
        insert('k1', { name: 'Old', lore: '["§7old"]', last: 10 });
        insert('k2', { name: 'New', last: 20 });
        insert('k3', { name: 'Pending', last: 30, pending: 1 });
        database.exec(`INSERT INTO collectable_place (key, world, x, y, z, account, reported_at, pending) VALUES
            ('k1', 'the_nether', 1, 64, 2, 'a', 5, 0), ('k1', 'overworld', 3, 64, 4, 'a', 6, 0), ('k1', 'overworld', 9, 9, 9, 'b', 7, 1)`);

        const response = await get('/collectables');

        expect(response.headers.get('Cache-Control')).toBe('public, max-age=600, stale-while-revalidate=3600');
        expect(response.headers.get('ETag')).toMatch(/^"c1-[\da-f]{16}"$/u);
        expect(await response.json()).toEqual({
            v: 1,
            items: [
                { type: 'PAPER', name: 'New', lore: [], enchant: {}, effects: [], first: 1, last: 20, places: [] },
                {
                    type: 'PAPER', name: 'Old', lore: ['§7old'], enchant: {}, effects: [], first: 1, last: 10,
                    places: [{ x: 3, y: 64, z: 4, world: 'overworld' }, { x: 1, y: 64, z: 2, world: 'the_nether' }],
                },
            ],
        });
    });

    test('a row the contract refuses is left out', async () => {
        insert('k1', { name: 'Broken', lore: 'not json', last: 10 });
        insert('k2', { name: 'Fine', last: 20 });
        expect(await get('/collectables').then(response => response.json())).toEqual({
            v: 1,
            items: [{ type: 'PAPER', name: 'Fine', lore: [], enchant: {}, effects: [], first: 1, last: 20, places: [] }],
        });
    });
});
