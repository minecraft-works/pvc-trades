import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { getAdminShops, resetAdminShops } from './admin-shops.js';
import type { KvStore } from './kv-store.js';

const URL_ = 'https://mapper.test/api/v2/fetch/all';
const WEEK_MS = 7 * 24 * 3_600_000;
const mapperShop = { shopName: 'Bimbus', shopOwner: '##ADMIN##', location: '1, 2, 3', world: 'World', recipes: [] };

function memoryKv(initial?: string): KvStore & { readonly stored: () => string | undefined } {
    let value: string | undefined = initial;
    return {
        get: () => Promise.resolve(value),
        put: (_key, next) => {
            value = next;
            return Promise.resolve();
        },
        stored: () => value,
    };
}

describe('admin shops cache', () => {
    const mapper = vi.fn<typeof fetch>();

    beforeEach(() => {
        resetAdminShops();
        vi.useFakeTimers();
        mapper.mockReset();
        mapper.mockImplementation(() => Promise.resolve(Response.json({ shops: { data: [mapperShop] } })));
        vi.stubGlobal('fetch', mapper);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    test('stores the fetched shops in KV, so a restarted Worker does not ask the mapper again', async () => {
        const kv = memoryKv();
        await getAdminShops({ url: URL_, kv });
        resetAdminShops();
        vi.advanceTimersByTime(WEEK_MS - 1000);

        const shops = await getAdminShops({ url: URL_, kv });

        expect(mapper).toHaveBeenCalledTimes(1);
        expect(shops?.shops).toHaveLength(1);
    });

    test('asks the mapper again after a week and keeps the stale KV copy when that fails', async () => {
        const kv = memoryKv();
        await getAdminShops({ url: URL_, kv });
        resetAdminShops();
        vi.advanceTimersByTime(WEEK_MS + 1000);
        mapper.mockImplementation(() => Promise.resolve(new Response('down', { status: 503 })));

        const shops = await getAdminShops({ url: URL_, kv });

        expect(mapper).toHaveBeenCalledTimes(2);
        expect(shops?.shops).toHaveLength(1);
    });

    test('ignores a corrupt KV value and fetches from the mapper', async () => {
        const kv = memoryKv('not json');

        const shops = await getAdminShops({ url: URL_, kv });

        expect(shops?.shops).toHaveLength(1);
        expect(kv.stored()).toContain('Server Admins');
    });

    test('works without KV, using memory only', async () => {
        await getAdminShops({ url: URL_, kv: undefined });
        await getAdminShops({ url: URL_, kv: undefined });

        expect(mapper).toHaveBeenCalledTimes(1);
    });

    test('serves nothing without a mapper URL', async () => {
        expect(await getAdminShops({ url: undefined, kv: memoryKv() })).toBeUndefined();
        expect(mapper).not.toHaveBeenCalled();
    });
});
