import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createSyncWorkerStub, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import { internalRequest } from './http.js';
import {
    MAX_PENDING_REPORTS, PUBLISH_INTERVAL_MS, ShopReports, TRUST_CHECK_INTERVAL_MS, trustedAccounts, UNATTRIBUTED_TTL_MS,
} from './shop-reports.js';

/** The protocol's example of a reported shop */
const MEGATRON = JSON.parse(readFileSync(new URL('../../docs/sync-protocol/examples/http-shop.json', import.meta.url), 'utf8')) as Record<string, unknown>;

const ANN = 'A'.repeat(22);
const BOB = 'B'.repeat(22);
const EVE = 'E'.repeat(22);

let stub: SyncWorkerStub;

/**
 * The object as a new Worker version with this secret starts it, over the same storage
 * @param trusted - Trusted account ids
 * @returns The object
 */
function restart(...trusted: readonly string[]): ShopReports {
    return new ShopReports(stub.shopReports().state, { ...stub.env, TRUSTED_SHOP_REPORTERS: trusted.join(',') });
}

/**
 * Report a shop to the object
 * @param object - The object
 * @param by - Reporting account
 * @param shop - Changes to the example shop
 * @returns Its answer's status
 */
async function report(object: ShopReports, by: string, shop: Record<string, unknown> = {}): Promise<number> {
    const response = await object.fetch(internalRequest('/report', { method: 'POST', body: JSON.stringify({ by, shop: { ...MEGATRON, ...shop } }) }));
    return response.status;
}

/**
 * The names of the published shops, sorted
 * @returns Names, as the shops Worker reads them from KV
 */
function published(): string[] {
    const stored = JSON.parse(stub.kv.get('reported-admin-shops') ?? '{"shops":[]}') as { shops: { name: string }[] };
    return stored.shops.map(shop => shop.name).toSorted((a, b) => a.localeCompare(b));
}

/** Store the example shop as the object stored it before it kept reporters, reported now */
function storeUnattributed(): void {
    stub.shopReports().state.rows(`INSERT INTO reports (id, shops, published, dirty) VALUES (1, '${JSON.stringify([{ ...MEGATRON, at: Date.now() }])}', 0, 1)`);
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    stub = createSyncWorkerStub();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('trusted accounts', () => {
    test('are the valid account ids of the secret', () => {
        expect(trustedAccounts({ TRUSTED_SHOP_REPORTERS: ` ${ANN} ,nope,${BOB},` })).toEqual(new Set([ANN, BOB]));
        expect(trustedAccounts({})).toEqual(new Set());
        expect(trustedAccounts(undefined)).toEqual(new Set());
    });
});

describe('publishing', () => {
    test('a trusted report publishes at once; later ones wait for the alarm, and none is lost', async () => {
        const object = restart(ANN);

        expect(await report(object, ANN)).toBe(204);
        await report(object, ANN, { x: 800, name: 'Second' });

        expect(published()).toEqual(['Megatron']);
        expect(stub.shopReports().state.alarm).toBe(Date.now() + PUBLISH_INTERVAL_MS);
        vi.setSystemTime(Date.now() + PUBLISH_INTERVAL_MS);
        await object.alarm();
        expect(published()).toEqual(['Megatron', 'Second']);
    });

    test('nothing is written while nothing is published', async () => {
        const object = restart(ANN);

        expect(await report(object, EVE)).toBe(202);

        expect(stub.kv.size).toBe(0);
    });

    test('a report KV refuses to write is kept and published later', async () => {
        const kv = stub.env.ADMIN_SHOPS_KV;
        if (!kv) { throw new Error('no KV'); }
        const put = vi.spyOn(kv, 'put').mockRejectedValueOnce(new Error('quota'));
        const object = restart(ANN);

        expect(await report(object, ANN)).toBe(204);
        expect(stub.kv.size).toBe(0);
        expect(stub.shopReports().state.alarm).toBe(Date.now() + PUBLISH_INTERVAL_MS);
        put.mockRestore();
        await object.alarm();
        expect(published()).toEqual(['Megatron']);
    });

    test('after a publish the object checks daily whether the trusted accounts changed', async () => {
        const object = restart(ANN);
        await report(object, ANN);

        expect(stub.shopReports().state.alarm).toBe(Date.now() + TRUST_CHECK_INTERVAL_MS);
        vi.setSystemTime(Date.now() + TRUST_CHECK_INTERVAL_MS);
        await object.alarm();
        expect(stub.shopReports().state.alarm).toBe(Date.now() + TRUST_CHECK_INTERVAL_MS);
    });
});

describe('pending reports', () => {
    test('keep at most 50, so a flood can\'t grow without bound', async () => {
        const object = restart();

        for (let index = 0; index < MAX_PENDING_REPORTS + 10; index += 1) {
            await report(object, EVE, { x: index * 10 });
        }

        expect(stub.shopReports().state.rows('SELECT count(*) AS n FROM pending')).toEqual([{ n: MAX_PENDING_REPORTS }]);
    });
});

describe('rolling back an account (ADR-048 section 5)', () => {
    test('taking it off the secret unpublishes its shops at the next report; other accounts\' stay', async () => {
        const before = restart(ANN, BOB);
        await report(before, ANN);
        vi.setSystemTime(Date.now() + PUBLISH_INTERVAL_MS);
        await report(before, BOB, { x: 800, name: 'Bob\'s' });
        expect(published()).toEqual(['Bob\'s', 'Megatron']);

        vi.setSystemTime(Date.now() + PUBLISH_INTERVAL_MS);
        await report(restart(BOB), EVE, { x: 900, name: 'Pending' });

        expect(published()).toEqual(['Bob\'s']);
    });

    test('without any report, the daily check unpublishes them; trusting it again brings them back', async () => {
        await report(restart(ANN), ANN);
        vi.setSystemTime(Date.now() + TRUST_CHECK_INTERVAL_MS);

        await restart().alarm();
        expect(published()).toEqual([]);

        vi.setSystemTime(Date.now() + TRUST_CHECK_INTERVAL_MS);
        await restart(ANN).alarm();
        expect(published()).toEqual(['Megatron']);
    });

    test('a trusted account\'s report of the same shop keeps it published', async () => {
        const object = restart(ANN, BOB);
        await report(object, ANN);
        vi.setSystemTime(Date.now() + PUBLISH_INTERVAL_MS);
        await report(object, BOB, { name: 'Megatron II' });

        vi.setSystemTime(Date.now() + PUBLISH_INTERVAL_MS);
        await restart(BOB).alarm();

        expect(published()).toEqual(['Megatron II']);
    });

    test('a pending account trusted later publishes as itself, and is rolled back like any other', async () => {
        await report(restart(), EVE);
        await report(restart(ANN, EVE), ANN, { x: 800, name: 'Ann\'s' });
        expect(published()).toEqual(['Ann\'s', 'Megatron']);

        vi.setSystemTime(Date.now() + TRUST_CHECK_INTERVAL_MS);
        await restart(ANN).alarm();

        expect(published()).toEqual(['Ann\'s']);
    });

});

describe('shops stored before reporters were kept (ADR-048 section 5)', () => {
    test('stay published for 14 days after their last report, then go at the daily check; the mapper\'s key stays', async () => {
        const mapper = JSON.stringify({ shops: [{ shopName: 'Spawn' }] });
        stub.kv.set('admin-shops', mapper);
        const reportedAt = Date.now();
        storeUnattributed();
        await restart().alarm();
        expect(published()).toEqual(['Megatron']);
        vi.setSystemTime(Date.now() + PUBLISH_INTERVAL_MS);
        await report(restart(ANN), ANN, { x: 800, name: 'Ann\'s' });
        expect(published()).toEqual(['Ann\'s', 'Megatron']);

        vi.setSystemTime(reportedAt + UNATTRIBUTED_TTL_MS);
        await restart(ANN).alarm();

        expect(published()).toEqual(['Ann\'s']);
        expect(stub.kv.get('admin-shops')).toBe(mapper);
        expect(stub.shopReports().state.alarm).toBe(Date.now() + TRUST_CHECK_INTERVAL_MS);
    });

    test('a trusted account\'s repeat of one adopts it: it stays, and is rolled back with that account', async () => {
        storeUnattributed();
        await restart(ANN).alarm();

        expect(await report(restart(ANN), ANN)).toBe(204);
        vi.setSystemTime(Date.now() + UNATTRIBUTED_TTL_MS);
        await restart(ANN).alarm();
        expect(published()).toEqual(['Megatron']);

        vi.setSystemTime(Date.now() + TRUST_CHECK_INTERVAL_MS);
        await restart(BOB).alarm();
        expect(published()).toEqual([]);
    });
});
