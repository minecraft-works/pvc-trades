import { beforeEach, describe, expect, test } from 'vitest';

import { createSyncWorkerStub, SYNC_TEST_ORIGIN, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import worker, { type Env } from './index.js';

/**
 * Every kind of answer of the sync Worker with its whole header set (status,
 * caching, CORS, body), pinned before the Worker moved onto workers/shared
 * (ADR-055): the routes must answer exactly as before.
 */

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const NO_STORE_JSON = { 'cache-control': 'no-store', 'content-type': 'application/json' };
const CORS = {
    'access-control-allow-origin': SYNC_TEST_ORIGIN,
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    'access-control-allow-headers': 'Authorization, Content-Type',
    'access-control-max-age': '86400',
    'vary': 'Origin',
};

let stub: SyncWorkerStub;

/** An answer as plain data */
interface Answer {
    readonly status: number;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
}

async function statusOf(request: Promise<Response>): Promise<number> {
    const response = await request;
    return response.status;
}

async function answerOf(response: Promise<Response>): Promise<Answer> {
    const answer = await response;
    return { status: answer.status, headers: Object.fromEntries(answer.headers), body: await answer.text() };
}

function call(path: string, init: RequestInit = {}, environment: Env = stub.env): Promise<Answer> {
    return answerOf(worker.fetch(new Request(`https://pvc-sync.test${path}`, init), environment));
}

async function token(kind: 'web' | 'mod' = 'web', trusted = false): Promise<string> {
    const response = await stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ kind, name: 'Device' }) });
    const { token: value } = await response.json() as { token: string };
    if (trusted) { stub.env.TRUSTED_SHOP_REPORTERS = value.split('.', 1)[0] ?? ''; }
    return value;
}

const error = (status: number, code: string, headers: Readonly<Record<string, string>> = {}): Answer => ({
    status, headers: { ...NO_STORE_JSON, ...headers }, body: JSON.stringify({ error: code }),
});

beforeEach(() => {
    stub = createSyncWorkerStub();
});

describe('answers without an Origin (the game mod)', () => {
    test('201 with JSON, no CORS', async () => {
        const answer = await call('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ kind: 'mod', name: 'Fabric mod' }) });

        expect(answer.status).toBe(201);
        expect(answer.headers).toEqual(NO_STORE_JSON);
        expect(Object.keys(JSON.parse(answer.body) as object)).toEqual(['token', 'deviceId']);
    });

    test('204 without a body', async () => {
        const value = await token();

        expect(await call('/account', { method: 'DELETE', headers: { Authorization: `Bearer ${value}` } })).toEqual({ status: 204, headers: { 'cache-control': 'no-store' }, body: '' });
    });

    test('a pairing code, from the pairing directory', async () => {
        const answer = await call('/pairing', { method: 'POST', headers: { Authorization: `Bearer ${await token()}` } });

        expect(answer.status).toBe(201);
        expect(answer.headers).toEqual(NO_STORE_JSON);
        const body = JSON.parse(answer.body) as { readonly code: unknown };
        expect(Object.keys(body)).toEqual(['code', 'expiresAt']);
        expect(body.code).toMatch(/^[\dA-Z]{8}$/u);
    });

    test('a preflight without an origin', async () => {
        expect(await call('/devices', { method: 'OPTIONS' })).toEqual({ status: 204, headers: { 'cache-control': 'no-store' }, body: '' });
    });

    test('errors: unknown routes and methods, websocket-only, bad bodies, tokens and accounts', async () => {
        expect(await call('/nowhere')).toEqual(error(404, 'not-found'));
        expect(await call('/accounts')).toEqual(error(404, 'not-found'));
        expect(await call('/devices', { method: 'POST' })).toEqual(error(404, 'not-found'));
        expect(await call('/map-art/piece/xyz', { method: 'DELETE' })).toEqual(error(404, 'not-found'));
        expect(await call('/map-art/groups/short', { method: 'DELETE' })).toEqual(error(404, 'not-found'));
        expect(await call('/ws?a=x')).toEqual(error(426, 'websocket-only'));
        expect(await call('/ws?a=x', { headers: { Upgrade: 'websocket' } })).toEqual(error(400, 'invalid'));
        expect(await call('/accounts', { method: 'POST', body: '{' })).toEqual(error(400, 'invalid'));
        expect(await call('/accounts', { method: 'POST', body: JSON.stringify({ kind: 'web', name: 'x'.repeat(20_000) }) })).toEqual(error(400, 'invalid'));
        expect(await call('/devices')).toEqual(error(401, 'unauthorized'));
        expect(await call('/pairing', { method: 'POST' })).toEqual(error(401, 'unauthorized'));
        expect(await call('/pairing/claim', { method: 'POST', body: JSON.stringify({ kind: 'mod', name: 'Mod', code: 'ABCD-EFGH' }) })).toEqual(error(404, 'unknown-code'));
    });

    test('a request that fails is 500 internal', async () => {
        const broken: Env = { ...stub.env, SYNC_ACCOUNT: { idFromName: () => { throw new Error('down'); }, get: () => { throw new Error('down'); } } };

        expect(await call('/accounts', { method: 'POST', body: JSON.stringify({ kind: 'web', name: 'x' }) }, broken)).toEqual(error(500, 'internal'));
    });

    test('rate limited is 429', async () => {
        stub.rateLimit = 'limit';

        expect(await call('/accounts', { method: 'POST', body: JSON.stringify({ kind: 'web', name: 'x' }) })).toEqual(error(429, 'rate-limited'));
    });
});

describe('answers to the app\'s origin', () => {
    test('a preflight', async () => {
        expect(await call('/devices', { method: 'OPTIONS', headers: { Origin: SYNC_TEST_ORIGIN } })).toEqual({
            status: 204, headers: { 'cache-control': 'no-store', ...CORS }, body: '',
        });
    });

    test('JSON, errors and 204 carry CORS', async () => {
        const value = await token();
        const headers = { Origin: SYNC_TEST_ORIGIN, Authorization: `Bearer ${value}` };

        const devices = await call('/devices', { headers });
        expect(devices.status).toBe(200);
        expect(devices.headers).toEqual({ ...NO_STORE_JSON, ...CORS });
        expect(await call('/nowhere', { headers })).toEqual(error(404, 'not-found', CORS));
        expect(await call('/account', { headers, method: 'DELETE' })).toEqual({ status: 204, headers: { 'cache-control': 'no-store', ...CORS }, body: '' });
    });

    test('another origin is refused without CORS', async () => {
        expect(await call('/devices', { headers: { Origin: 'https://evil.example' } })).toEqual(error(403, 'origin'));
    });
});

describe('the game\'s reports', () => {
    const SHOP = { name: 'Megatron', x: -356, y: 99, z: 54, world: 'overworld', trades: [{ costs: [{ type: 'PAPER', name: '', lore: [], amount: 1 }], result: { type: 'PAPER', name: 'Ticket', lore: [], amount: 1 } }] };

    test('a browser\'s token is 403 mod-only, pending is 202 JSON, published 204', async () => {
        const trusted = await token('mod', true);
        const browser = await token('web');
        const module_ = await token('mod');
        const post = (value: string): Promise<Answer> => call('/shops', { method: 'POST', headers: { Authorization: `Bearer ${value}` }, body: JSON.stringify(SHOP) });

        expect(await post(browser)).toEqual(error(403, 'mod-only'));
        expect(await post(module_)).toEqual({ status: 202, headers: NO_STORE_JSON, body: JSON.stringify({ status: 'pending' }) });
        expect(await post(trusted)).toEqual({ status: 204, headers: { 'cache-control': 'no-store' }, body: '' });
    });

    test('an invalid report is 400, and a missing binding 503', async () => {
        const module_ = await token('mod', true);
        const headers = { Authorization: `Bearer ${module_}` };
        const unbound: Env = { ...stub.env };
        Reflect.deleteProperty(unbound, 'ADMIN_SHOPS_KV');
        Reflect.deleteProperty(unbound, 'HISTORY_DB');

        expect(await call('/shops', { headers, method: 'POST', body: '{}' })).toEqual(error(400, 'invalid'));
        expect(await call('/map-art', { headers, method: 'POST', body: '{}' })).toEqual(error(400, 'invalid'));
        expect(await call('/shops', { headers, method: 'POST', body: '{}' }, unbound)).toEqual(error(503, 'unavailable'));
        expect(await call('/map-art/seen', { headers, method: 'POST', body: '{}' }, unbound)).toEqual(error(503, 'unavailable'));
    });

    test('a piece of pictures not sent yet is 409 with the missing hashes; groups and removals of others 403/404', async () => {
        const module_ = await token('mod', true);
        const headers = { Authorization: `Bearer ${module_}` };
        const hash = 'a'.repeat(64);
        const piece = { name: 'Wall', width: 2, height: 1, cells: [{ hash, rotation: 0 }, { hash: 'b'.repeat(64), rotation: 0 }], seen: { x: 1, y: 2, z: 3, world: 'overworld' } };

        expect(await call('/map-art/piece', { headers, method: 'POST', body: JSON.stringify(piece) })).toEqual({
            status: 409, headers: NO_STORE_JSON, body: JSON.stringify({ error: 'missing-pictures', missing: [hash, 'b'.repeat(64)] }),
        });
        expect(await call(`/map-art/piece/${hash}`, { headers, method: 'DELETE' })).toEqual(error(404, 'not-found'));
        expect(await call('/map-art/groups/abcdefgh', { headers, method: 'DELETE' })).toEqual(error(404, 'not-found'));
        const untrusted = { Authorization: `Bearer ${await token('mod')}` };
        expect(await call('/map-art/groups', { method: 'POST', headers: untrusted, body: '{}' })).toEqual(error(403, 'not-trusted'));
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
