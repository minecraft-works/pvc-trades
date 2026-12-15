import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

import * as v from 'valibot';
import { beforeEach, expect, test } from 'vitest';

import { MapArtIndexSchema } from '../../src/contracts/map-art-index.js';
import { MAP_PICTURE_BYTES } from '../../src/contracts/map-colors.js';
import { createSyncWorkerStub, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import worker from '../history/index.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

const example = (name: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(`../../docs/sync-protocol/examples/${name}`, import.meta.url), 'utf8')) as Record<string, unknown>;

/** Garden (4 maps) and Long Cat (3 maps) at the shop of the Sunset example */
const BUNDLES = { ...example('http-map-art-bundles.json'), x: -56, y: 66, z: 55 };
const SUNSET = example('http-map-art.json');

let stub: SyncWorkerStub;

beforeEach(() => {
    stub = createSyncWorkerStub();
});

async function moduleToken(trusted: boolean): Promise<string> {
    const created = await stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'Fabric mod', kind: 'mod' }) });
    const { token } = await created.json() as { token: string };
    if (trusted) { stub.env.TRUSTED_SHOP_REPORTERS = [stub.env.TRUSTED_SHOP_REPORTERS, token.split('.', 1)[0]].filter(Boolean).join(','); }
    return token;
}

function post(path: string, token: string, body: unknown): Promise<Response> {
    return stub.fetch(path, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
}

/**
 * A map of a bundle, as `POST /map-art` sends it
 * @param part - Its slot
 * @param parts - The bundle's maps
 * @returns Body
 */
function slot(part: number, parts: number): unknown {
    const map = { id: 100 + part, colors: deflateRawSync(new Uint8Array(MAP_PICTURE_BYTES).fill(4 + part)).toString('base64') };
    return { ...SUNSET, item: { type: 'BUNDLE', name: 'Garden' }, part, parts, map };
}

/**
 * The bundles of the index, as `type name: slots` with `#` for a picture and `-` for none; the
 * index rebuilt now as if its last build were long ago (it rebuilds at most every five minutes, ADR-055)
 * @returns e.g. `['BUNDLE Garden: #---']`
 */
async function bundles(): Promise<readonly string[]> {
    stub.historyDatabase.exec('UPDATE map_art_index SET built_at = 0');
    const response = await worker.fetch(new Request('https://pvc-history.test/map-art'), { DB: stub.historyDatabase, ALLOWED_ORIGINS: '' });
    const parsed = v.safeParse(MapArtIndexSchema, await response.json());
    expect(parsed.issues).toBeUndefined();
    if (!parsed.success) { return []; }
    return parsed.output.shops.flatMap(shop => shop.items
        .filter(item => item.type.endsWith('BUNDLE'))
        .map(item => `${item.type} ${item.name}: ${item.pictures.map(hash => (hash ? '#' : '-')).join('')}`));
}

test('a trade window\'s bundles of maps are listed with empty slots until their pictures come', async () => {
    const token = await moduleToken(true);

    const response = await post('/map-art/bundles', token, BUNDLES);
    expect(response.status).toBe(204);
    await post('/map-art', token, slot(0, 4));

    expect(await bundles()).toEqual(['BUNDLE Garden: #---', 'RED_BUNDLE Long Cat: ---']);
});

test('a bundle that now holds fewer maps loses the pictures of the slots it lost', async () => {
    const token = await moduleToken(true);
    await post('/map-art', token, slot(0, 4));
    await post('/map-art', token, slot(3, 4));

    await post('/map-art/bundles', token, { ...BUNDLES, bundles: [{ type: 'BUNDLE', name: 'Garden', maps: 2 }] });

    expect(await bundles()).toEqual(['BUNDLE Garden: #-']);
});

test('an account not trusted waits, can\'t change a published bundle, and publishes with a trusted report', async () => {
    const stranger = await moduleToken(false);
    const trusted = await moduleToken(true);
    await post('/map-art/bundles', trusted, { ...BUNDLES, bundles: [{ type: 'BUNDLE', name: 'Garden', maps: 4 }] });

    const response = await post('/map-art/bundles', stranger, { ...BUNDLES, bundles: [{ type: 'BUNDLE', name: 'Garden', maps: 1 }, { type: 'BUNDLE', name: 'Fish', maps: 2 }] });

    expect(response.status).toBe(202);
    expect(await bundles()).toEqual(['BUNDLE Garden: ----']);
    stub.env.TRUSTED_SHOP_REPORTERS = `${stub.env.TRUSTED_SHOP_REPORTERS ?? ''},${stranger.split('.', 1)[0] ?? ''}`;
    await post('/map-art/bundles', trusted, { ...BUNDLES, bundles: [{ type: 'BUNDLE', name: 'Garden', maps: 4 }] });
    expect(await bundles()).toEqual(['BUNDLE Fish: --', 'BUNDLE Garden: ----']);
});

test('only bundles of maps, with a count, are taken', async () => {
    const token = await moduleToken(true);

    for (const bundle of [{ type: 'FILLED_MAP', name: 'Sunset', maps: 1 }, { type: 'BUNDLE', name: 'Empty', maps: 0 }, { type: 'BUNDLE', name: 'Huge', maps: 65 }]) {
        const refused = await post('/map-art/bundles', token, { ...BUNDLES, bundles: [bundle] });
        expect(refused.status).toBe(400);
    }
    const none = await post('/map-art/bundles', token, { ...BUNDLES, bundles: [] });
    expect(none.status).toBe(400);
});
