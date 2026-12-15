import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { SYNC_LIMITS } from '../../../src/contracts/limits.js';
import { createSyncWorkerStub, type SyncWorkerStub } from '../../../tests/helpers/sync-worker-stub.js';
import { CLAIM_FAILURE_BUDGET, CLAIM_WINDOW_MS } from '../pairing-store.js';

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

function postAccount(body: string): Promise<Response> {
    return stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body });
}

function claim(code: string, kind = 'mod'): Promise<Response> {
    return stub.fetch('/pairing/claim', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ code, kind, name: 'Fabric mod' }) });
}

beforeEach(() => {
    stub = createSyncWorkerStub();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('accounts and pairing', () => {
    test('creates an account whose token lists its one device', async () => {
        const { token, deviceId } = await createAccount();
        expect(token).toMatch(/^[\w-]{22}\.[\w-]{43}$/u);

        const response = await stub.fetch('/devices', { headers: { Authorization: `Bearer ${token}` } });
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.json()).toMatchObject({
            self: deviceId,
            devices: [{ id: deviceId, name: 'Chrome on Windows', kind: 'web' }],
        });
    });

    test('stores only the hash of a device secret', async () => {
        const { token, accountId } = await createAccount();
        const rows = stub.account(accountId).state.rows('SELECT hash FROM device');
        expect(rows).toHaveLength(1);
        expect(String(rows[0]?.['hash'])).not.toContain(token.split('.', 2)[1]);
    });

    test('a pairing code adds a device once, typed in any case and with a dash', async () => {
        const { token } = await createAccount();
        const code = await pairingCode(token);
        expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/u);

        const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`;
        const response = await claim(typed);
        expect(response.status).toBe(201);
        const joined = await response.json() as { token: string; deviceId: string };
        expect(joined.token.split('.', 1)[0]).toBe(token.split('.', 1)[0]);

        expect(await statusOf(claim(code))).toBe(404);
        const devices = await bodyOf(stub.fetch('/devices', { headers: { Authorization: `Bearer ${joined.token}` } }));
        expect(devices).toMatchObject({ devices: [{ kind: 'web' }, { kind: 'mod' }] });
    });

    test('a pairing code stops working after five minutes, and a new one ends the previous', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { token } = await createAccount();
        const expired = await pairingCode(token);
        vi.setSystemTime(Date.now() + SYNC_LIMITS.PAIRING_CODE_TTL_MS + 1);
        expect(await statusOf(claim(expired))).toBe(404);

        const first = await pairingCode(token);
        const second = await pairingCode(token);
        expect(await statusOf(claim(first))).toBe(404);
        expect(await statusOf(claim(second))).toBe(201);
    });

    test('refuses a pairing code without a valid token, and unknown codes', async () => {
        expect(await statusOf(stub.fetch('/pairing', { method: 'POST' }))).toBe(401);
        const { accountId } = await createAccount();
        const forged = `${accountId}.${'x'.repeat(43)}`;
        expect(await statusOf(stub.fetch('/pairing', { method: 'POST', headers: { Authorization: `Bearer ${forged}` } }))).toBe(401);
        expect(await statusOf(claim('ABCD-EFGH'))).toBe(404);
        expect(await statusOf(claim('not a code'))).toBe(404);
    });

    test('limits account creation and code claims per IP address, and refuses when the limiter fails', async () => {
        stub.rateLimit = 'limit';
        expect(await statusOf(stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'x', kind: 'web' }) }))).toBe(429);
        expect(await statusOf(claim('ABCDEFGH'))).toBe(429);
        stub.rateLimit = 'fail';
        expect(await statusOf(claim('ABCDEFGH'))).toBe(429);
    });

    test('counts an IPv6 host\'s claims by its /64, so new addresses don\'t lift the limit', async () => {
        const counts = new Map<string, number>();
        vi.spyOn(stub.env.RATE_LIMITER, 'limit').mockImplementation(({ key }) => {
            counts.set(key, (counts.get(key) ?? 0) + 1);
            return Promise.resolve({ success: (counts.get(key) ?? 0) <= 10 });
        });
        const claimFrom = (address: string): Promise<number> => statusOf(stub.fetch('/pairing/claim', {
            method: 'POST',
            headers: { ...JSON_HEADERS, 'CF-Connecting-IP': address },
            body: JSON.stringify({ code: 'ZZZZ-ZZZZ', kind: 'mod', name: 'Fabric mod' }),
        }));

        const rotating = await Promise.all(Array.from({ length: 11 }, (_unused, index) => claimFrom(['2001', 'db8', '0', '7', '', (index + 1).toString(16)].join(':'))));

        expect(rotating.slice(0, 10).every(status => status === 404)).toBe(true);
        expect(rotating[10]).toBe(429);
        expect(await claimFrom(['2001', 'db8', '0', '8', '', '1'].join(':'))).toBe(404);
    });

    test('refuses every claim for the rest of the window once everyone together sent too many wrong codes', async () => {
        vi.useFakeTimers({ now: CLAIM_WINDOW_MS * 1000, toFake: ['Date'] });
        const { token } = await createAccount();
        const code = await pairingCode(token);
        // The window's wrong claims but one, as if sent: a thousand requests here would be slow under coverage
        stub.pairing().state.rows(`INSERT OR REPLACE INTO claim_failure (id, slot, count) VALUES (1, ${String(Math.floor(Date.now() / CLAIM_WINDOW_MS))}, ${String(CLAIM_FAILURE_BUDGET - 1)})`);
        expect(await statusOf(claim('ZZZZ-ZZZZ'))).toBe(404);
        expect(await statusOf(claim(code))).toBe(429);
        vi.setSystemTime(Date.now() + CLAIM_WINDOW_MS);
        expect(await statusOf(claim(await pairingCode(token)))).toBe(201);
    });

    test('refuses invalid registrations and oversized bodies', async () => {
        expect(await statusOf(postAccount('{"name":"","kind":"web"}'))).toBe(400);
        expect(await statusOf(postAccount('{"name":"x","kind":"tv"}'))).toBe(400);
        expect(await statusOf(postAccount('not json'))).toBe(400);
        expect(await statusOf(postAccount(JSON.stringify({ name: 'x', kind: 'web', pad: 'x'.repeat(SYNC_LIMITS.MAX_MESSAGE_BYTES) })))).toBe(400);
    });

    test('an account has at most ten devices', async () => {
        const { token } = await createAccount();
        for (let index = 1; index < SYNC_LIMITS.MAX_DEVICES; index++) {
            expect(await statusOf(claim(await pairingCode(token)))).toBe(201);
        }
        const response = await claim(await pairingCode(token));
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({ error: 'limit' });
    });
});
