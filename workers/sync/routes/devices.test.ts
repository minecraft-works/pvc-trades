import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { SYNC_LIMITS } from '../../../src/contracts/limits.js';
import { createSyncWorkerStub, type FakeSocket, type SyncWorkerStub } from '../../../tests/helpers/sync-worker-stub.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

let stub: SyncWorkerStub;

async function statusOf(request: Promise<Response>): Promise<number> {
    const response = await request;
    return response.status;
}

async function bodyOf(request: Promise<Response>): Promise<unknown> {
    const response = await request;
    return response.json();
}

async function createAccount(name = 'Chrome on Windows'): Promise<{ token: string; deviceId: string; accountId: string }> {
    const response = await stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name, kind: 'web' }) });
    expect(response.status).toBe(201);
    const body = await response.json() as { token: string; deviceId: string };
    return { ...body, accountId: body.token.split('.', 1)[0] ?? '' };
}

async function pairingCode(token: string): Promise<string> {
    const response = await stub.fetch('/pairing', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    expect(response.status).toBe(201);
    const body = await response.json() as { code: string };
    return body.code;
}

function claim(code: string, kind = 'mod'): Promise<Response> {
    return stub.fetch('/pairing/claim', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ code, kind, name: 'Fabric mod' }) });
}

async function connect(accountId: string, token: string, since?: number): Promise<FakeSocket> {
    const socket = stub.connect(accountId);
    await stub.message(accountId, socket, { token, type: 'hello', v: 1, ...(since !== undefined && { since }) });
    return socket;
}

beforeEach(() => {
    stub = createSyncWorkerStub();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('devices', () => {
    test('removing a device ends its token and closes its sockets', async () => {
        const { token, accountId } = await createAccount();
        const joined = await bodyOf(claim(await pairingCode(token))) as { token: string; deviceId: string };
        const socket = await connect(accountId, joined.token);

        const response = await stub.fetch(`/devices/${joined.deviceId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
        expect(response.status).toBe(204);
        expect(socket.messages().at(-1)).toEqual({ type: 'revoked' });
        expect(socket.closeCode).toBe(4003);
        expect(await statusOf(stub.fetch('/devices', { headers: { Authorization: `Bearer ${joined.token}` } }))).toBe(401);
    });

    test('deleting the account removes its data and every token', async () => {
        const { token, accountId } = await createAccount();
        const socket = await connect(accountId, token);
        await stub.message(accountId, socket, { type: 'ops', id: 1, ops: [{ c: 'prefs', k: 'player', v: 'Steve' }] });

        expect(await statusOf(stub.fetch('/account', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }))).toBe(204);
        expect(socket.closeCode).toBe(4003);
        expect(await statusOf(stub.fetch('/devices', { headers: { Authorization: `Bearer ${token}` } }))).toBe(401);
        expect(stub.account(accountId).state.alarm).toBeUndefined();
    });

    test('the daily alarm deletes an account nobody used for a year', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { token, accountId } = await createAccount();
        const { object, state } = stub.account(accountId);
        expect(state.alarm).toBeGreaterThan(Date.now());

        await object.alarm();
        expect(await statusOf(stub.fetch('/devices', { headers: { Authorization: `Bearer ${token}` } }))).toBe(200);

        vi.setSystemTime(Date.now() + SYNC_LIMITS.ACCOUNT_TTL_MS + 1);
        await object.alarm();
        expect(await statusOf(stub.fetch('/devices', { headers: { Authorization: `Bearer ${token}` } }))).toBe(401);
    });
});
