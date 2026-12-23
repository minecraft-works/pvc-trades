import { describe, expect, test } from 'vitest';

import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import { replayingClient, stubClient } from './stub-client.js';
import { countAccountRows, unpublishMapArt } from './unpublish-map-art.js';

const MIGRATIONS = new URL('../../workers/history/migrations', import.meta.url);
const BAD = 'B'.repeat(22);
const GOOD = 'G'.repeat(22);

/**
 * Map art of a trusted account gone bad (BAD) next to a good one's (GOOD)
 * @returns The database
 */
function seededDatabase(): D1Stub {
    const database = createD1Stub(MIGRATIONS);
    database.exec(`
        INSERT INTO map_picture (hash, colors, first_seen) VALUES ('h1', '', 1), ('h2', '', 1), ('h3', '', 1);
        INSERT INTO map_art (world, x, y, z, type, name, part, hash, parts, map_id, account, reported_at) VALUES
            ('overworld', 1, 2, 3, 'FILLED_MAP', 'Fake', 0, 'h1', 0, 7, '${BAD}', 1),
            ('overworld', 1, 2, 3, 'FILLED_MAP', 'Real', 0, 'h2', 0, 8, '${GOOD}', 1);
        INSERT INTO map_art_pending (account, world, x, y, z, type, name, part, hash, parts, map_id, reported_at) VALUES
            ('${BAD}', 'overworld', 1, 2, 3, 'FILLED_MAP', 'Later', 0, 'h1', 0, 7, 1);
        INSERT INTO map_gallery (hash, name, world, x, y, z, map_id, account, reported_at, pending) VALUES
            ('h1', 'Fake', '', 0, 0, 0, 7, '${BAD}', 1, 0), ('h2', 'Real', '', 0, 0, 0, 8, '${GOOD}', 1, 0);
        INSERT INTO map_piece (key, width, height, cells, name, world, x, y, z, account, reported_at, pending, by_hand) VALUES
            ('k-bad', 1, 1, '[]', 'Fake wall', 'overworld', 0, 0, 0, '${BAD}', 1, 0, 1),
            ('k-good', 1, 1, '[]', 'Real wall', 'overworld', 0, 0, 0, '${GOOD}', 1, 0, 0),
            ('k-removed', 1, 1, '[]', 'Removed wall', 'overworld', 0, 0, 0, '${BAD}', 2, 2, 0);
        INSERT INTO map_piece_cell (key, hash) VALUES ('k-bad', 'h1'), ('k-good', 'h2'), ('k-removed', 'h3');
        INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending) VALUES
            ('k-bad', 'overworld', 0, 0, 0, '${BAD}', 1, 0), ('h2', 'overworld', 5, 5, 5, '${GOOD}', 1, 0);
        INSERT INTO map_bundle (world, x, y, z, type, name, maps, account, reported_at, pending) VALUES
            ('overworld', 1, 2, 3, 'BUNDLE', 'Fake', 4, '${BAD}', 1, 0);
        INSERT INTO map_group (id, account, created_at) VALUES ('g-own', '${BAD}', 1), ('g-shared', '${BAD}', 1);
        INSERT INTO map_group_member (map, group_id, account, at) VALUES ('h1', 'g-own', '${BAD}', 1), ('h2', 'g-shared', '${GOOD}', 1);
        INSERT INTO map_stack_member (photo, stack, account, at) VALUES ('h1', 'apart', '${BAD}', 1), ('h2', 's-good', '${GOOD}', 1);
    `);
    return database;
}

describe('unpublishMapArt', () => {
    test('counts what the account last reported', async () => {
        await expect(countAccountRows(stubClient(seededDatabase()), BAD)).resolves.toEqual({
            map_art: 1, map_art_pending: 1, map_gallery: 1, map_piece: 2, map_place: 1, map_bundle: 1, map_group_member: 1, map_stack_member: 1,
        });
    });

    test('takes the account\'s map art off the website, brings back what it removed, and runs twice alike', async () => {
        const database = seededDatabase();
        await unpublishMapArt(replayingClient(stubClient(database)), BAD);

        expect(database.rows('SELECT name FROM map_art')).toEqual([{ name: 'Real' }]);
        expect(database.rows('SELECT * FROM map_art_pending')).toEqual([]);
        expect(database.rows('SELECT hash FROM map_gallery')).toEqual([{ hash: 'h2' }]);
        expect(database.rows('SELECT key, pending, account FROM map_piece ORDER BY key')).toEqual([
            { key: 'k-good', pending: 0, account: GOOD },
            { key: 'k-removed', pending: 0, account: '' },
        ]);
        expect(database.rows('SELECT key FROM map_piece_cell ORDER BY key')).toEqual([{ key: 'k-good' }, { key: 'k-removed' }]);
        expect(database.rows('SELECT key FROM map_place')).toEqual([{ key: 'h2' }]);
        expect(database.rows('SELECT * FROM map_bundle')).toEqual([]);
        expect(database.rows('SELECT id FROM map_group')).toEqual([{ id: 'g-shared' }]);
        expect(database.rows('SELECT map FROM map_group_member')).toEqual([{ map: 'h2' }]);
        expect(database.rows('SELECT photo FROM map_stack_member')).toEqual([{ photo: 'h2' }]);
        await expect(countAccountRows(stubClient(database), BAD)).resolves.toEqual(expect.objectContaining({ map_art: 0, map_piece: 0 }));
    });
});
