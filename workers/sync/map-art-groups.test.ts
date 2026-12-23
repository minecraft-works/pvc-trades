import { beforeEach, describe, expect, test } from 'vitest';

import { createSyncWorkerStub, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import worker from '../history/index.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const [A, B, C] = ['a', 'b', 'c'].map(letter => letter.repeat(64));

let stub: SyncWorkerStub;

beforeEach(() => {
    stub = createSyncWorkerStub();
});

/**
 * A browser's device token
 * @param trusted - Its account is trusted
 * @returns The token
 */
async function browserToken(trusted: boolean): Promise<string> {
    const created = await stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'Chrome on Windows', kind: 'web' }) });
    const { token } = await created.json() as { token: string };
    if (trusted) { stub.env.TRUSTED_SHOP_REPORTERS = [stub.env.TRUSTED_SHOP_REPORTERS, token.split('.', 1)[0]].filter(Boolean).join(','); }
    return token;
}

/**
 * Move maps to a group, or back to automatic
 * @param token - A device's token
 * @param body - `{ maps, to }`
 * @returns The answer's status
 */
async function move(token: string, body: unknown): Promise<number> {
    const response = await stub.fetch('/map-art/groups', { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return response.status;
}

/**
 * Ungroup a group
 * @param token - A device's token
 * @param id - The group
 * @returns The answer's status
 */
async function ungroup(token: string, id: string): Promise<number> {
    const response = await stub.fetch(`/map-art/groups/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    return response.status;
}

/**
 * The history Worker's groups, over the same database
 * @returns `GET /map-art/groups`
 */
async function groups(): Promise<unknown> {
    const response = await worker.fetch(new Request('https://pvc-history.test/map-art/groups'), { DB: stub.historyDatabase, ALLOWED_ORIGINS: '' });
    return response.json();
}

describe('groups of map art made by hand', () => {
    test('a trusted account\'s browser puts maps in a group; anyone else\'s may not', async () => {
        expect(await move(await browserToken(false), { maps: [A], to: 'group-one' })).toBe(403);
        const token = await browserToken(true);

        expect(await move(token, { maps: [A, B], to: 'group-one' })).toBe(204);
        expect(await groups()).toEqual({ v: 1, groups: { 'group-one': [A, B] }, stacks: {} });
        expect(await move(token, { maps: [A, A], to: 'group-one' })).toBe(400);
        expect(await move(token, { maps: [A], to: 'x' })).toBe(400);
    });

    test('moving maps on and back to automatic; an emptied group goes, and every change is logged', async () => {
        const token = await browserToken(true);
        await move(token, { maps: [A, B], to: 'group-one' });
        await move(token, { maps: [B, C], to: 'group-two' });
        await move(token, { maps: [A] });

        expect(await groups()).toEqual({ v: 1, groups: { 'group-two': [B, C] }, stacks: {} });
        expect(stub.historyDatabase.rows('SELECT id FROM map_group')).toEqual([{ id: 'group-two' }]);
        expect(stub.historyDatabase.rows('SELECT map, from_group, to_group, action FROM map_group_log ORDER BY id')).toEqual([
            { map: A, from_group: null, to_group: 'group-one', action: 'move' },
            { map: B, from_group: null, to_group: 'group-one', action: 'move' },
            { map: B, from_group: 'group-one', to_group: 'group-two', action: 'move' },
            { map: C, from_group: null, to_group: 'group-two', action: 'move' },
            { map: A, from_group: 'group-one', to_group: null, action: 'move' },
        ]);
    });

    test('ungrouping gives a group\'s maps back to the automatic grouping, and is logged', async () => {
        const token = await browserToken(true);
        await move(token, { maps: [A, B], to: 'group-one' });

        expect(await ungroup(token, 'group-one')).toBe(204);
        expect(await ungroup(token, 'group-one')).toBe(404);
        expect(await groups()).toEqual({ v: 1, groups: {}, stacks: {} });
        expect(stub.historyDatabase.rows('SELECT map, to_group, action FROM map_group_log WHERE action = \'ungroup\' ORDER BY map'))
            .toEqual([{ map: A, to_group: null, action: 'ungroup' }, { map: B, to_group: null, action: 'ungroup' }]);
    });
});
