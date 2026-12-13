import { DatabaseSync } from 'node:sqlite';

import { describe, expect, test } from 'vitest';

import { internalRequest } from './http.js';
import { PairingDirectory } from './pairing-directory.js';
import type { DurableObjectState, SqlValue } from './runtime.js';

const ACCOUNT = 'A'.repeat(22);

const unused = (): never => { throw new Error('not used'); };

/**
 * The directory over an in-memory SQLite database
 * @returns The object
 */
function directory(): PairingDirectory {
    const database = new DatabaseSync(':memory:');
    const state: DurableObjectState = {
        storage: {
            sql: {
                exec: (query, ...bindings) => {
                    const rows = database.prepare(query).all(...bindings) as Record<string, SqlValue>[];
                    return { toArray: () => rows };
                },
            },
            transactionSync: work => work(),
            setAlarm: unused,
            deleteAlarm: unused,
            deleteAll: unused,
        },
        acceptWebSocket: unused,
        getWebSockets: () => [],
    };
    return new PairingDirectory(state, undefined);
}

async function call(object: PairingDirectory, path: string, body: unknown, method = 'POST'): Promise<{ status: number; body: unknown }> {
    const response = await object.fetch(internalRequest(path, { method, ...(method === 'POST' && { body: JSON.stringify(body) }) }));
    return { status: response.status, body: await response.json() };
}

describe('the pairing directory', () => {
    test('makes a code for an account, and a claim of it names the account once', async () => {
        const object = directory();

        const created = await call(object, '/create', { accountId: ACCOUNT });
        expect(created.status).toBe(201);
        const { code } = created.body as { code: string };
        expect(await call(object, '/claim', { code })).toEqual({ status: 200, body: { accountId: ACCOUNT } });
        expect(await call(object, '/claim', { code })).toEqual({ status: 404, body: { error: 'unknown-code' } });
    });

    test('refuses a code for an account id that isn\'t one, a code that isn\'t one, and other calls', async () => {
        const object = directory();

        expect(await call(object, '/create', { accountId: 'short' })).toEqual({ status: 400, body: { error: 'invalid' } });
        expect(await call(object, '/claim', { code: 'not a code' })).toEqual({ status: 404, body: { error: 'unknown-code' } });
        expect(await call(object, '/claim', {})).toEqual({ status: 404, body: { error: 'unknown-code' } });
        expect(await call(object, '/other', {})).toEqual({ status: 404, body: { error: 'not-found' } });
        expect(await call(object, '/claim', undefined, 'GET')).toEqual({ status: 405, body: { error: 'method' } });
    });
});
