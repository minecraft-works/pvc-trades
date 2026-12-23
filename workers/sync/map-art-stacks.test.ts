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
 * Stack photos, set them apart, or give them back to the automatic stacks
 * @param token - A device's token
 * @param body - `{ photos, to }`
 * @returns The answer's status
 */
async function stack(token: string, body: unknown): Promise<number> {
    const response = await stub.fetch('/map-art/stacks', { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return response.status;
}

/**
 * The history Worker's stacks made by hand, over the same database
 * @returns The `stacks` of `GET /map-art/groups`
 */
async function stacks(): Promise<unknown> {
    const response = await worker.fetch(new Request('https://pvc-history.test/map-art/groups'), { DB: stub.historyDatabase, ALLOWED_ORIGINS: '' });
    const { stacks: made } = await response.json() as { stacks: unknown };
    return made;
}

describe('stacks of map art made by hand', () => {
    test('a trusted account\'s browser stacks photos or sets them apart; anyone else\'s may not', async () => {
        expect(await stack(await browserToken(false), { photos: [A, B], to: 'stack-one' })).toBe(403);
        const token = await browserToken(true);

        expect(await stack(token, { photos: [A, B], to: 'stack-one' })).toBe(204);
        expect(await stack(token, { photos: [C], to: 'apart' })).toBe(204);
        expect(await stacks()).toEqual({ 'apart': [C], 'stack-one': [A, B] });
        expect(await stack(token, { photos: [A, A], to: 'stack-one' })).toBe(400);
        expect(await stack(token, { photos: [A], to: 'x' })).toBe(400);
    });

    test('back to the automatic stacks, and every change logged', async () => {
        const token = await browserToken(true);
        await stack(token, { photos: [A, B], to: 'stack-one' });
        await stack(token, { photos: [B], to: 'apart' });
        await stack(token, { photos: [A, B] });

        expect(await stacks()).toEqual({});
        expect(stub.historyDatabase.rows('SELECT photo, from_stack, to_stack FROM map_stack_log ORDER BY id')).toEqual([
            { photo: A, from_stack: null, to_stack: 'stack-one' },
            { photo: B, from_stack: null, to_stack: 'stack-one' },
            { photo: B, from_stack: 'stack-one', to_stack: 'apart' },
            { photo: A, from_stack: 'stack-one', to_stack: null },
            { photo: B, from_stack: 'apart', to_stack: null },
        ]);
    });
});
