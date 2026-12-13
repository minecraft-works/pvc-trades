import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MAP_PICTURE_BYTES } from '../../src/contracts/map-colors.js';
import { createSyncWorkerStub, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import { MAX_PICTURES_PER_NAME } from './map-art-reports.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** The example of docs/sync-protocol.md: a filled map "Sunset" at -56, 66, 55 */
const EXAMPLE = JSON.parse(readFileSync(new URL('../../docs/sync-protocol/examples/http-map-art.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const EXAMPLE_HASH = 'ed5e7a45bbc6c29b347d378dbef18583daada6d07991abdb5ba81a1ef6617ed7';

/** The example of a picture sent without a link: "Chess", seen at 812, 70, -1204 */
const UNLINKED = JSON.parse(readFileSync(new URL('../../docs/sync-protocol/examples/http-map-art-unlinked.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const UNLINKED_HASH = '754c159b5fdda4c0c54aaac33846db852cf544e1c9b35c6868172434556e42db';

let stub: SyncWorkerStub;

beforeEach(() => {
    stub = createSyncWorkerStub();
});

/**
 * An account with a browser and a game mod
 * @param trusted - Whether the account's reports publish (`TRUSTED_SHOP_REPORTERS`)
 * @returns The browser's and the mod's tokens, and the account id
 */
async function pairedTokens(trusted = true): Promise<{ web: string; mod: string; accountId: string }> {
    const created = await stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'Chrome', kind: 'web' }) });
    const { token } = await created.json() as { token: string };
    const accountId = token.split('.', 1)[0] ?? '';
    const pairing = await stub.fetch('/pairing', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const { code } = await pairing.json() as { code: string };
    const claimed = await stub.fetch('/pairing/claim', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ code, kind: 'mod', name: 'Fabric mod' }) });
    const gameToken = (await claimed.json() as { token: string }).token;
    if (trusted) { trust(accountId); }
    return { web: token, mod: gameToken, accountId };
}

function trust(accountId: string): void {
    stub.env.TRUSTED_SHOP_REPORTERS = [stub.env.TRUSTED_SHOP_REPORTERS, accountId].filter(Boolean).join(',');
}

/**
 * A picture of one colour, as the mod sends it
 * @param index - Colour index of every pixel
 * @returns Base64 of the raw deflate
 */
function colors(index: number): string {
    return deflateRawSync(new Uint8Array(MAP_PICTURE_BYTES).fill(index)).toString('base64');
}

async function statusOf(request: Promise<Response>): Promise<number> {
    const response = await request;
    return response.status;
}

function post(token: string, body: unknown): Promise<Response> {
    return stub.fetch('/map-art', { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
}

/**
 * A bundle's slot
 * @param part - The slot, 0 first
 * @param parts - Maps in the bundle
 * @param index - Colour index of its picture
 * @returns The report
 */
function slot(part: number, parts: number, index: number): unknown {
    return { ...EXAMPLE, item: { type: 'BUNDLE', name: 'Garden' }, part, parts, map: { id: 100 + part, colors: colors(index) } };
}

function published(): Record<string, unknown>[] {
    return stub.historyDatabase.rows('SELECT type, name, part, parts, hash, map_id FROM map_art ORDER BY type, part, reported_at');
}

function gallery(): Record<string, unknown>[] {
    return stub.historyDatabase.rows('SELECT hash, name, world, pending FROM map_gallery ORDER BY name');
}

describe('map art pictures the game mod reports', () => {
    test('publishes a trusted mod\'s picture, known by the hash of its indices', async () => {
        const { mod } = await pairedTokens();

        expect(await statusOf(post(mod, EXAMPLE))).toBe(204);

        expect(published()).toEqual([{ type: 'FILLED_MAP', name: 'Sunset', part: 0, parts: 0, hash: EXAMPLE_HASH, map_id: 4711 }]);
        expect(stub.historyDatabase.rows('SELECT hash, colors FROM map_picture')).toEqual([{ hash: EXAMPLE_HASH, colors: (EXAMPLE['map'] as { colors: string }).colors }]);
    });

    test('takes pictures from mods only', async () => {
        const { web } = await pairedTokens();

        expect(await statusOf(post(web, EXAMPLE))).toBe(403);
        expect(published()).toEqual([]);
    });

    test.each([
        ['all transparent', { ...EXAMPLE, map: { id: 1, colors: colors(3) } }],
        ['an index the game lacks', { ...EXAMPLE, map: { id: 1, colors: colors(250) } }],
        ['not deflate', { ...EXAMPLE, map: { id: 1, colors: btoa('not a picture') } }],
        ['a bundle without its slot', { ...EXAMPLE, item: { type: 'BUNDLE', name: 'Garden' } }],
        ['too large a body', { ...EXAMPLE, pad: 'x'.repeat(33_000) }],
    ])('refuses %s', async (_name, body) => {
        const { mod } = await pairedTokens();

        expect(await statusOf(post(mod, body))).toBe(400);
        expect(published()).toEqual([]);
    });

    test('limits pictures per account and IP address with its own limiter', async () => {
        const { mod } = await pairedTokens();
        const limit = vi.spyOn(stub.env.MAP_ART_LIMITER, 'limit').mockImplementation(({ key }) => Promise.resolve({ success: !key.startsWith('map-art:') }));

        expect(await statusOf(post(mod, EXAMPLE))).toBe(429);
        limit.mockRestore();
    });

    test('answers 503 without the history database', async () => {
        const { mod } = await pairedTokens();
        delete stub.env.HISTORY_DB;

        expect(await statusOf(post(mod, EXAMPLE))).toBe(503);
    });

    test('a bundle\'s slot keeps its newest picture, and a smaller bundle loses the slots past it', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { mod } = await pairedTokens();
        await post(mod, slot(0, 3, 10));
        await post(mod, slot(2, 3, 11));
        vi.setSystemTime(Date.now() + 1000);

        await post(mod, slot(0, 2, 12));

        expect(published().map(({ part, parts, map_id }) => ({ part, parts, map_id }))).toEqual([{ part: 0, parts: 2, map_id: 100 }]);
        vi.useRealTimers();
    });

    test(`a filled map's name keeps its newest ${String(MAX_PICTURES_PER_NAME)} pictures: the parts of a large piece`, async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { mod } = await pairedTokens();
        for (let picture = 0; picture <= MAX_PICTURES_PER_NAME; picture++) {
            vi.setSystemTime(1_800_000_000_000 + picture * 1000);
            await post(mod, { ...EXAMPLE, map: { id: picture, colors: colors(4 + picture) } });
        }

        const ids = published().map(row => row['map_id']);

        expect(ids).toHaveLength(MAX_PICTURES_PER_NAME);
        expect(ids).not.toContain(0);
        vi.useRealTimers();
    });
});

describe('map art of accounts that are not trusted', () => {
    test('waits as pending, and publishes with its next report once the account is trusted', async () => {
        const stranger = await pairedTokens(false);

        const response = await post(stranger.mod, EXAMPLE);

        expect(response.status).toBe(202);
        expect(await response.json()).toEqual({ status: 'pending' });
        expect(published()).toEqual([]);
        expect(gallery()).toEqual([{ hash: EXAMPLE_HASH, name: 'Sunset', world: 'overworld', pending: 1 }]);

        trust(stranger.accountId);
        await post(stranger.mod, slot(0, 1, 20));

        expect(published().map(row => row['name'])).toEqual(['Garden', 'Sunset']);
        expect(stub.historyDatabase.rows('SELECT * FROM map_art_pending')).toEqual([]);
        expect(gallery().map(row => row['pending'])).toEqual([0, 0]);
    });

    test('can\'t rename or move a published picture', async () => {
        const trusted = await pairedTokens();
        const stranger = await pairedTokens(false);
        await post(trusted.mod, UNLINKED);

        await post(stranger.mod, { ...UNLINKED, name: 'Rude', seen: { x: 0, y: 64, z: 0, world: 'the_end' } });

        expect(gallery()).toEqual([{ hash: UNLINKED_HASH, name: 'Chess', world: 'overworld', pending: 0 }]);
    });
});

describe('map art without a link', () => {
    test('goes to the gallery only, with its name and where it was seen', async () => {
        const { mod } = await pairedTokens();

        expect(await statusOf(post(mod, UNLINKED))).toBe(204);

        expect(published()).toEqual([]);
        expect(stub.historyDatabase.rows('SELECT name, world, x, y, z, map_id FROM map_gallery'))
            .toEqual([{ name: 'Chess', world: 'overworld', x: 812, y: 70, z: -1204, map_id: 902 }]);
    });

    test('a link sent later adds it to the shop\'s item and keeps where it was seen', async () => {
        const { mod } = await pairedTokens();
        const linkedWithoutPlace = { ...EXAMPLE, seen: undefined };
        await post(mod, { name: 'Sunset', seen: EXAMPLE['seen'], map: EXAMPLE['map'] });

        await post(mod, linkedWithoutPlace);

        expect(published()).toHaveLength(1);
        expect(gallery()).toEqual([{ hash: EXAMPLE_HASH, name: 'Sunset', world: 'overworld', pending: 0 }]);
    });

    test.each([
        ['without where it was seen', { map: UNLINKED['map'] }],
        ['with half a link', { ...UNLINKED, item: { type: 'FILLED_MAP', name: 'Chess' } }],
    ])('refuses a picture %s', async (_name, body) => {
        const { mod } = await pairedTokens();

        expect(await statusOf(post(mod, body))).toBe(400);
        expect(gallery()).toEqual([]);
    });
});
