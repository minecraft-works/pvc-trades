import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, test } from 'vitest';

import { createSyncWorkerStub, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';

/** docs/sync-protocol.md "Compatibility": what the Worker answers a device newer than itself */
const EXAMPLES = new URL('../../docs/sync-protocol/examples/', import.meta.url);

const read = (name: string): string => readFileSync(new URL(name, EXAMPLES), 'utf8');

let stub: SyncWorkerStub;

async function createAccount(): Promise<{ token: string; accountId: string }> {
    const response = await stub.fetch('/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Fabric mod', kind: 'mod' }) });
    const { token } = await response.json() as { token: string };
    return { token, accountId: token.split('.', 1)[0] ?? '' };
}

beforeEach(() => {
    stub = createSyncWorkerStub();
});

describe('messages from a newer device', () => {
    test('a message of a type the Worker doesn\'t know is refused as invalid, and the socket stays open', async () => {
        const { token, accountId } = await createAccount();
        const socket = stub.connect(accountId);
        await stub.message(accountId, socket, { type: 'hello', v: 1, token });
        socket.clear();

        await stub.message(accountId, socket, read('client-unknown-type.json'));

        expect(socket.messages()).toEqual([{ type: 'error', code: 'invalid' }]);
        expect(socket.closeCode).toBeUndefined();
    });

    test('a field the Worker doesn\'t know is ignored: the other devices get the message without it', async () => {
        const { token, accountId } = await createAccount();
        const game = stub.connect(accountId);
        await stub.message(accountId, game, { type: 'hello', v: 1, token });
        const phone = stub.connect(accountId);
        await stub.message(accountId, phone, { type: 'hello', v: 1, token });
        phone.clear();

        await stub.message(accountId, game, read('client-unknown-field.json'));

        expect(phone.messages()).toEqual([expect.objectContaining({ type: 'presence', player: 'Steve', yaw: 92.5 })]);
        expect(phone.messages()[0]).not.toHaveProperty('pitch');
    });

    test('a hello of a version the Worker doesn\'t speak is refused as invalid; a version 1 hello still works', async () => {
        const { token, accountId } = await createAccount();
        const socket = stub.connect(accountId);

        const hello = { ...(JSON.parse(read('client-hello-unsupported-version.json')) as object), token };
        await stub.message(accountId, socket, hello);
        expect(socket.messages()).toEqual([{ type: 'error', code: 'invalid' }]);
        expect(socket.closeCode).toBeUndefined();

        await stub.message(accountId, socket, { type: 'hello', v: 1, token });
        expect(socket.messages()[1]).toMatchObject({ type: 'welcome' });
    });

    test('ops with an entry of a collection the Worker doesn\'t know are refused whole as invalid; nothing is stored', async () => {
        const { token, accountId } = await createAccount();
        const socket = stub.connect(accountId);
        await stub.message(accountId, socket, { type: 'hello', v: 1, token });
        socket.clear();

        await stub.message(accountId, socket, read('client-ops-unknown-collection.json'));

        expect(socket.messages()).toEqual([{ type: 'error', code: 'invalid' }]);
        expect(socket.closeCode).toBeUndefined();
        const again = stub.connect(accountId);
        await stub.message(accountId, again, { type: 'hello', v: 1, token });
        expect(again.messages()[0]).toMatchObject({ type: 'welcome', rev: 0, entries: [] });
    });
});
