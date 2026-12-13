import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { SYNC_LIMITS } from '../../src/sync/sync-protocol.js';
import { createSyncWorkerStub, type FakeSocket, SYNC_TEST_ORIGIN, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import { internalRequest } from './http.js';
import { CLAIM_FAILURE_BUDGET, CLAIM_WINDOW_MS } from './pairing-store.js';
import { MAX_PENDING_REPORTS, PUBLISH_INTERVAL_MS, ShopReports } from './shop-reports.js';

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

    test('refuses every claim for the rest of the window once everyone together sent too many wrong codes', async () => {
        vi.useFakeTimers({ now: CLAIM_WINDOW_MS * 1000, toFake: ['Date'] });
        const { token } = await createAccount();
        const code = await pairingCode(token);
        for (let index = 0; index < CLAIM_FAILURE_BUDGET; index++) {
            expect(await statusOf(claim('ZZZZ-ZZZZ'))).toBe(404);
        }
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

describe('origins and routes', () => {
    test('answers the app origin with CORS headers and preflights', async () => {
        const preflight = await stub.fetch('/devices', { method: 'OPTIONS', headers: { Origin: SYNC_TEST_ORIGIN } });
        expect(preflight.status).toBe(204);
        expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(SYNC_TEST_ORIGIN);
        expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');

        const response = await stub.fetch('/devices', { headers: { Origin: SYNC_TEST_ORIGIN } });
        expect(response.status).toBe(401);
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe(SYNC_TEST_ORIGIN);
    });

    test('refuses browsers of other origins, and lets requests without an origin (the game mod) through', async () => {
        expect(await statusOf(stub.fetch('/devices', { headers: { Origin: 'https://evil.example' } }))).toBe(403);
        const response = await stub.fetch('/devices');
        expect(response.status).toBe(401);
        expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    });

    test('answers unknown routes with 404 and a WebSocket route without upgrade with 426', async () => {
        expect(await statusOf(stub.fetch('/nope'))).toBe(404);
        expect(await statusOf(stub.fetch('/ws?a=AAAAAAAAAAAAAAAAAAAAAA'))).toBe(426);
        expect(await statusOf(stub.fetch('/ws?a=short', { headers: { Upgrade: 'websocket' } }))).toBe(400);
    });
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

describe('WebSocket session', () => {
    test('hello is answered with everything and the number of other listening devices', async () => {
        const { token, accountId } = await createAccount();
        const first = await connect(accountId, token);
        expect(first.messages()).toMatchObject([
            { type: 'welcome', rev: 0, full: true, entries: [], watchers: 0 },
            { type: 'watchers', count: 0 },
        ]);

        const second = await connect(accountId, token);
        expect(second.messages()[0]).toMatchObject({ type: 'welcome', watchers: 1 });
        expect(first.messages().at(-1)).toEqual({ type: 'watchers', count: 1 });

        stub.account(accountId).object.webSocketClose(second, 1000);
        expect(first.messages().at(-1)).toEqual({ type: 'watchers', count: 0 });
    });

    test('operations are acknowledged and sent to the other devices', async () => {
        const { token, accountId } = await createAccount();
        const phone = await connect(accountId, token);
        const game = await connect(accountId, token);
        phone.clear();
        game.clear();

        await stub.message(accountId, phone, { type: 'ops', id: 7, ops: [{ c: 'progress', k: 'key-1', v: true }] });
        expect(phone.messages()).toEqual([{ type: 'ack', id: 7, rev: 1 }]);
        expect(game.messages()).toMatchObject([{ type: 'changes', rev: 1, entries: [{ c: 'progress', k: 'key-1', v: true }] }]);

        await stub.message(accountId, game, { type: 'ops', id: 1, ops: [{ c: 'progress', k: 'key-1', v: null }] });
        expect(phone.messages().at(-1)).toMatchObject({ type: 'changes', rev: 2, entries: [{ c: 'progress', k: 'key-1' }] });
    });

    test('a device that reconnects gets only what changed since its revision', async () => {
        const { token, accountId } = await createAccount();
        const socket = await connect(accountId, token);
        await stub.message(accountId, socket, { type: 'ops', id: 1, ops: [{ c: 'prefs', k: 'player', v: 'Steve' }] });
        await stub.message(accountId, socket, { type: 'ops', id: 2, ops: [{ c: 'prefs', k: 'flipAlerts', v: true }] });

        const again = await connect(accountId, token, 1);
        expect(again.messages()[0]).toMatchObject({ type: 'welcome', rev: 2, full: false, entries: [{ c: 'prefs', k: 'flipAlerts', v: true }] });
    });

    test('a refused message gets an error with its id and changes nothing', async () => {
        const { token, accountId } = await createAccount();
        const socket = await connect(accountId, token);
        socket.clear();

        await stub.message(accountId, socket, { type: 'ops', id: 3, ops: [{ c: 'cart', k: 'key', v: { q: 1 } }] });
        expect(socket.messages()).toEqual([{ type: 'error', code: 'invalid', id: 3 }]);

        await stub.message(accountId, socket, 'x'.repeat(SYNC_LIMITS.MAX_MESSAGE_BYTES + 1));
        await stub.message(accountId, socket, '{"type":"dance"}');
        expect(socket.messages().slice(1)).toEqual([{ type: 'error', code: 'too-large' }, { type: 'error', code: 'invalid' }]);
        expect(socket.closeCode).toBeUndefined();
    });

    test('closes a socket with a wrong token or without hello first', async () => {
        const { accountId } = await createAccount();
        const wrong = stub.connect(accountId);
        await stub.message(accountId, wrong, { type: 'hello', v: 1, token: `${accountId}.${'y'.repeat(43)}` });
        expect(wrong.messages()).toEqual([{ type: 'error', code: 'unauthorized' }]);
        expect(wrong.closeCode).toBe(4001);

        const other = await createAccount();
        const foreign = stub.connect(accountId);
        await stub.message(accountId, foreign, { type: 'hello', v: 1, token: other.token });
        expect(foreign.closeCode).toBe(4001);

        const silent = stub.connect(accountId);
        await stub.message(accountId, silent, { type: 'ops', id: 1, ops: [{ c: 'prefs', k: 'player', v: 'x' }] });
        expect(silent.messages()).toEqual([{ type: 'error', code: 'hello-first' }]);
        expect(silent.closeCode).toBe(4001);
    });

    test('passes a position on to the other devices at most once a second, and answers pings', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { token, accountId } = await createAccount();
        const web = await connect(accountId, token);
        const game = await connect(accountId, token);
        web.clear();
        game.clear();
        const position = { type: 'presence', player: 'Steve', x: 10.5, y: 64, z: -3, world: 'overworld', yaw: 90 };

        await stub.message(accountId, game, position);
        await stub.message(accountId, game, { ...position, x: 11 });
        vi.setSystemTime(Date.now() + SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS);
        await stub.message(accountId, game, { ...position, x: 12 });

        expect(web.messages()).toMatchObject([
            { type: 'presence', player: 'Steve', x: 10.5, y: 64, z: -3, world: 'overworld', yaw: 90 },
            { type: 'presence', x: 12 },
        ]);
        expect(game.messages()).toEqual([]);

        await stub.message(accountId, game, { type: 'ping' });
        expect(game.messages()).toEqual([{ type: 'pong' }]);
    });

    test('closes sockets that never said hello when another connects', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { accountId } = await createAccount();
        const silent = stub.connect(accountId);
        vi.setSystemTime(Date.now() + 31_000);
        stub.connect(accountId);
        expect(silent.closeCode).toBe(4008);
    });

    test('a flood of sockets without hello cannot push out a device: the silent ones go first, told to try again', async () => {
        const { token, accountId } = await createAccount();
        const device = await connect(accountId, token);
        const flood = Array.from({ length: 40 }, () => stub.connect(accountId));

        expect(device.closeCode).toBeUndefined();
        expect(flood.filter(socket => socket.closeCode !== undefined).every(socket => socket.closeCode === 4008)).toBe(true);
    });
});

/** The protocol's example of a reported shop */
const MEGATRON = readFileSync(new URL('../../docs/sync-protocol/examples/http-shop.json', import.meta.url), 'utf8');

/**
 * An account with a browser and a game mod
 * @param trusted - Whether the account's shop reports publish (`TRUSTED_SHOP_REPORTERS`)
 * @returns The browser's and the mod's tokens, and the account id
 */
async function pairedTokens(trusted = true): Promise<{ web: string; mod: string; accountId: string }> {
    const { token, accountId } = await createAccount();
    const response = await claim(await pairingCode(token));
    const joined = await response.json() as { token: string };
    if (trusted) { stub.env.TRUSTED_SHOP_REPORTERS = [stub.env.TRUSTED_SHOP_REPORTERS, accountId].filter(Boolean).join(','); }
    return { web: token, mod: joined.token, accountId };
}

/**
 * Report a shop
 * @param token - The device's token; none to send none
 * @param body - The shop
 * @returns The Worker's answer
 */
function report(token: string | undefined, body = MEGATRON): Promise<Response> {
    return stub.fetch('/shops', { method: 'POST', headers: { ...JSON_HEADERS, ...(token !== undefined && { Authorization: `Bearer ${token}` }) }, body });
}

describe('shops the game mod reports', () => {
    test('keeps a shop a mod reports for the shops Worker', async () => {
        const { mod } = await pairedTokens();

        const response = await report(mod);

        expect(response.status).toBe(204);
        expect(JSON.parse(stub.kv.get('reported-admin-shops') ?? '{}')).toMatchObject({
            shops: [{ name: 'Megatron', x: -356, y: 99, z: 54, world: 'overworld', trades: [{ result: { name: 'Playtime Certificate' } }, {}] }],
        });
    });

    test('takes reports from mods only, with a valid token', async () => {
        const { web } = await pairedTokens();

        expect(await statusOf(report(web))).toBe(403);
        expect(await statusOf(report(undefined))).toBe(401);
        expect(await statusOf(report(`${web.slice(0, 23)}${'x'.repeat(43)}`))).toBe(401);
        expect(stub.kv.size).toBe(0);
    });

    test('refuses an invalid shop and too many reports', async () => {
        const { mod } = await pairedTokens();
        const shop = JSON.parse(MEGATRON) as { trades: unknown[] };

        expect(await statusOf(report(mod, JSON.stringify({ ...shop, trades: [] })))).toBe(400);
        expect(await statusOf(report(mod, JSON.stringify({ ...shop, world: 'World' })))).toBe(400);
        expect(await statusOf(report(mod, 'not json'))).toBe(400);
        stub.rateLimit = 'limit';
        expect(await statusOf(report(mod))).toBe(429);
        expect(stub.kv.size).toBe(0);
    });

    test('publishes reports at most every five minutes: later ones wait for the alarm, and none is lost', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { mod } = await pairedTokens();
        const shop = JSON.parse(MEGATRON) as { x: number; name: string };
        const published = (): unknown[] => (JSON.parse(stub.kv.get('reported-admin-shops') ?? '{"shops":[]}') as { shops: unknown[] }).shops;

        await report(mod);
        await report(mod, JSON.stringify({ ...shop, x: 800, name: 'Second' }));
        await report(mod, JSON.stringify({ ...shop, x: 900, name: 'Third' }));

        expect(published()).toHaveLength(1);
        const { object, state } = stub.shopReports();
        expect(state.alarm).toBe(Date.now() + PUBLISH_INTERVAL_MS);
        vi.setSystemTime(Date.now() + PUBLISH_INTERVAL_MS);
        await object.alarm();
        expect(published()).toHaveLength(3);
    });

    test('keeps a report when KV refuses the write, and publishes it later', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { mod } = await pairedTokens();
        const kv = stub.env.ADMIN_SHOPS_KV;
        if (!kv) { throw new Error('no KV'); }
        const put = vi.spyOn(kv, 'put').mockRejectedValueOnce(new Error('quota'));

        expect(await statusOf(report(mod))).toBe(204);
        expect(stub.kv.size).toBe(0);
        put.mockRestore();
        await stub.shopReports().object.alarm();
        expect(stub.kv.get('reported-admin-shops')).toContain('Megatron');
    });

    test('limits reports per IP address too: free accounts don\'t lift the limit', async () => {
        const { mod } = await pairedTokens();
        const limit = vi.spyOn(stub.env.RATE_LIMITER, 'limit').mockImplementation(({ key }) => Promise.resolve({ success: !key.startsWith('shop:test-ip') }));

        const response = await stub.fetch('/shops', { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${mod}`, 'CF-Connecting-IP': 'test-ip' }, body: MEGATRON });

        expect(response.status).toBe(429);
        limit.mockRestore();
    });
});

describe('shop reports of accounts that are not trusted', () => {
    test('wait as pending: answered 202, never published, and a published shop at the place stays', async () => {
        const trusted = await pairedTokens();
        const stranger = await pairedTokens(false);
        await report(trusted.mod);
        const shop = JSON.parse(MEGATRON) as { name: string };

        const response = await report(stranger.mod, JSON.stringify({ ...shop, name: 'Fake' }));

        expect(response.status).toBe(202);
        expect(await response.json()).toEqual({ status: 'pending' });
        expect(stub.kv.get('reported-admin-shops')).toContain('Megatron');
        expect(stub.kv.get('reported-admin-shops')).not.toContain('Fake');
        expect(stub.shopReports().state.rows('SELECT account FROM pending')).toEqual([{ account: stranger.accountId }]);
    });

    test('keep at most 50, so a flood can\'t grow without bound', async () => {
        const { mod } = await pairedTokens(false);
        const shop = JSON.parse(MEGATRON) as { x: number };

        for (let index = 0; index < MAX_PENDING_REPORTS + 10; index += 1) {
            await report(mod, JSON.stringify({ ...shop, x: index * 10 }));
        }

        expect(stub.shopReports().state.rows('SELECT count(*) AS n FROM pending')).toEqual([{ n: MAX_PENDING_REPORTS }]);
        expect(stub.kv.size).toBe(0);
    });

    test('are published once the account is trusted, with the next report', async () => {
        const later = await pairedTokens(false);
        const owner = await pairedTokens(false);
        await report(later.mod);
        const { state } = stub.shopReports();
        // A new secret means a new Worker version: the object starts again with the new list
        const restarted = new ShopReports(state, { ...stub.env, TRUSTED_SHOP_REPORTERS: `${owner.accountId},${later.accountId}` });
        const shop = JSON.parse(MEGATRON) as { x: number; name: string };

        const response = await restarted.fetch(internalRequest('/report', { method: 'POST', body: JSON.stringify({ by: owner.accountId, shop: { ...shop, x: 800, name: 'Owner' } }) }));

        expect(response.status).toBe(204);
        expect(stub.kv.get('reported-admin-shops')).toContain('Megatron');
        expect(stub.kv.get('reported-admin-shops')).toContain('Owner');
        expect(state.rows('SELECT account FROM pending')).toEqual([]);
    });
});
