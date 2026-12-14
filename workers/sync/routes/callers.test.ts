import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createSyncWorkerStub, type SyncWorkerStub } from '../../../tests/helpers/sync-worker-stub.js';
import { gameReporter, ipKey, isRateLimited } from './callers.js';

let stub: SyncWorkerStub;

async function token(kind: 'web' | 'mod'): Promise<{ token: string; accountId: string }> {
    const response = await stub.fetch('/accounts', { method: 'POST', body: JSON.stringify({ kind, name: 'Device' }) });
    const { token: value } = await response.json() as { token: string };
    return { token: value, accountId: value.split('.', 1)[0] ?? '' };
}

function request(value?: string, ip?: string): Request {
    const headers: Record<string, string> = {};
    if (value !== undefined) { headers['Authorization'] = `Bearer ${value}`; }
    if (ip !== undefined) { headers['CF-Connecting-IP'] = ip; }
    return new Request('https://pvc-sync.test/shops', { headers, method: 'POST' });
}

beforeEach(() => {
    stub = createSyncWorkerStub();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('rate limits', () => {
    test('count per kind and network: an IPv4 address, or an IPv6 /64', () => {
        expect(ipKey(request(undefined, 'test-ip'), 'claim')).toBe('claim:test-ip');
        expect(ipKey(request(), 'claim')).toBe('claim:unknown');
        const host = (...rest: readonly string[]): Request => request(undefined, ['2001', 'db8', '0', '1', ...rest].join(':'));
        expect(ipKey(host('', 'a'), 'claim')).toBe(ipKey(host('ffff', '', 'b'), 'claim'));
        expect(ipKey(host('', 'a'), 'claim')).toBe(`claim:${['2001', 'db8', '0', '1'].join(':')}::/64`);
    });

    test('a limiter that fails refuses (fail closed)', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => { /* expected */ });

        expect(await isRateLimited({ limit: () => Promise.reject(new Error('down')) }, 'k')).toBe(true);
        expect(await isRateLimited({ limit: () => Promise.resolve({ success: true }) }, 'k')).toBe(false);
        expect(await isRateLimited({ limit: () => Promise.resolve({ success: false }) }, 'k')).toBe(true);
    });
});

describe('a game report\'s sender', () => {
    test('is the account of a mod\'s token', async () => {
        const module_ = await token('mod');

        expect(await gameReporter(request(module_.token), stub.env, { kind: 'shop', limiter: stub.env.RATE_LIMITER })).toEqual({ accountId: module_.accountId, kind: 'mod' });
    });

    test('a browser is refused unless the report allows a trusted account\'s browser', async () => {
        const web = await token('web');
        const limit = { kind: 'map-art', limiter: stub.env.MAP_ART_LIMITER, trustedBrowsers: true };

        const refused = await gameReporter(request(web.token), stub.env, limit);
        expect(refused instanceof Response && refused.status).toBe(403);
        stub.env.TRUSTED_SHOP_REPORTERS = web.accountId;
        expect(await gameReporter(request(web.token), stub.env, limit)).toEqual({ accountId: web.accountId, kind: 'web' });
    });

    test('no token or a wrong one is 401; too many reports per account or per IP address 429', async () => {
        const module_ = await token('mod');
        const limit = { kind: 'shop', limiter: stub.env.RATE_LIMITER };
        const status = async (sent: Request): Promise<number | false> => {
            const answer = await gameReporter(sent, stub.env, limit);
            return answer instanceof Response && answer.status;
        };

        expect(await status(request())).toBe(401);
        expect(await status(request(`${module_.accountId}.${'x'.repeat(43)}`))).toBe(401);
        const keys: string[] = [];
        vi.spyOn(stub.env.RATE_LIMITER, 'limit').mockImplementation(({ key }) => {
            keys.push(key);
            return Promise.resolve({ success: key !== 'shop:other-ip' });
        });
        expect(await status(request(module_.token, 'other-ip'))).toBe(429);
        expect(keys).toEqual([`shop:${module_.accountId}`, 'shop:other-ip']);
    });
});
