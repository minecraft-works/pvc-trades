import { beforeEach, describe, expect, test } from 'vitest';

import { createSyncWorkerStub, type SyncWorkerStub } from '../../../tests/helpers/sync-worker-stub.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

const REPORT = { items: [{ type: 'PAPER', name: 'Playtime Certificate', enchant: { 'minecraft:infinity': 1 } }] };

let stub: SyncWorkerStub;

beforeEach(() => {
    stub = createSyncWorkerStub();
});

async function tokenOf(kind: 'mod' | 'web'): Promise<string> {
    const created = await stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ kind, name: 'Device' }) });
    const { token } = await created.json() as { token: string };
    return token;
}

async function status(token: string, body: string): Promise<number> {
    const response = await stub.fetch('/collectables', { body, method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` } });
    return response.status;
}

describe('POST /collectables', () => {
    test('a mod\'s report is taken; a body that isn\'t one, or is too large, is invalid', async () => {
        const token = await tokenOf('mod');
        expect(await status(token, JSON.stringify(REPORT))).toBe(202);
        expect(await status(token, JSON.stringify({ items: [{ type: 'paper' }] }))).toBe(400);
        expect(await status(token, 'not json')).toBe(400);
        expect(await status(token, JSON.stringify({ items: [{ type: 'PAPER', name: 'x'.repeat(60_000) }] }))).toBe(400);
    });

    test('a browser\'s token, no token, and a call without the database are refused', async () => {
        expect(await status(await tokenOf('web'), JSON.stringify(REPORT))).toBe(403);
        expect(await status('nobody.secret', JSON.stringify(REPORT))).toBe(401);
        const token = await tokenOf('mod');
        Reflect.deleteProperty(stub.env, 'HISTORY_DB');
        expect(await status(token, JSON.stringify(REPORT))).toBe(503);
    });
});
