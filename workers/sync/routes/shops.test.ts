import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createSyncWorkerStub, type SyncWorkerStub } from '../../../tests/helpers/sync-worker-stub.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

let stub: SyncWorkerStub;

async function statusOf(request: Promise<Response>): Promise<number> {
    const response = await request;
    return response.status;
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

beforeEach(() => {
    stub = createSyncWorkerStub();
});

afterEach(() => {
    vi.useRealTimers();
});

/** The protocol's example of a reported shop */
const MEGATRON = readFileSync(new URL('../../../docs/sync-protocol/examples/http-shop.json', import.meta.url), 'utf8');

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
});
