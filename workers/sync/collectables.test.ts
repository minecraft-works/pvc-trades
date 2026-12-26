import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, test } from 'vitest';

import { parseCollectablesIndex, type SeenCollectable } from '../../src/contracts/collectables.js';
import { createSyncWorkerStub, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import worker from '../history/index.js';
import { collectableKey } from './collectables.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** A hung Nerchius Poop and a certificate in a player's inventory */
const REPORT = JSON.parse(readFileSync(new URL('../../docs/sync-protocol/examples/http-collectables.json', import.meta.url), 'utf8')) as {
    readonly items: readonly [Record<string, unknown>, Record<string, unknown>];
};
const [POOP, CERTIFICATE] = REPORT.items;

let stub: SyncWorkerStub;

beforeEach(() => {
    stub = createSyncWorkerStub();
});

async function moduleToken(trusted = true): Promise<string> {
    const created = await stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'Fabric mod', kind: 'mod' }) });
    const { token } = await created.json() as { token: string };
    if (trusted) { stub.env.TRUSTED_SHOP_REPORTERS = [stub.env.TRUSTED_SHOP_REPORTERS, token.split('.', 1)[0]].filter(Boolean).join(','); }
    return token;
}

function post(token: string, body: unknown): Promise<Response> {
    return stub.fetch('/collectables', { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
}

async function status(token: string, body: unknown): Promise<number> {
    const response = await post(token, body);
    return response.status;
}

/**
 * The published items
 * @returns Them, by name
 */
async function published(): Promise<readonly SeenCollectable[]> {
    const response = await worker.fetch(new Request('https://pvc-history.test/collectables'), { DB: stub.historyDatabase, ALLOWED_ORIGINS: '' });
    const index = parseCollectablesIndex(await response.json());
    return (index?.items ?? []).toSorted((a, b) => a.name.localeCompare(b.name));
}

async function placesOf(name: string): Promise<readonly unknown[] | undefined> {
    const items = await published();
    return items.find(item => item.name === name)?.places;
}

const at = (x: number, z = -1204): Record<string, unknown> => ({ ...POOP, seen: { x, z, y: 70, world: 'overworld' } });

describe('POST /collectables', () => {
    test('a trusted account\'s items publish; a hung one with where it hangs, a placed rare block with its block, a pocketed one without', async () => {
        expect(await status(await moduleToken(), REPORT)).toBe(204);

        const items = await published();
        expect(items.map(item => [item.type, item.places])).toEqual([
            ['DRAGON_EGG', [{ x: 0, y: 66, z: 0, world: 'the_end' }]],
            ['LINGERING_POTION', []],
            ['BROWN_DYE', [{ x: 812, y: 70, z: -1204, world: 'overworld' }]],
            ['PAPER', []],
        ]);
        expect(items[2]).toMatchObject({ type: 'BROWN_DYE', lore: POOP['lore'], enchant: POOP['enchant'] });
        expect(items[1]).toMatchObject({
            type: 'LINGERING_POTION',
            name: 'Dose of Rotten Cats',
            color: 2_668_680,
            effects: [
                { id: 'minecraft:instant_damage', amplifier: 2, duration: 220 },
                { id: 'minecraft:haste', amplifier: 0, duration: 60 },
            ],
        });
    });

    test('another account\'s wait, can\'t change a published item, and publish once it is trusted', async () => {
        const trusted = await moduleToken();
        const other = await moduleToken(false);
        await post(trusted, { items: [CERTIFICATE] });

        const pending = await post(other, { items: [at(100), CERTIFICATE] });
        expect(pending.status).toBe(202);
        expect(await pending.json()).toEqual({ status: 'pending' });
        const items = await published();
        expect(items.map(item => item.name)).toEqual(['Playtime Certificate']);
        expect(stub.historyDatabase.rows('SELECT name, pending FROM collectable ORDER BY name')).toEqual([
            { name: 'Nerchius Poop', pending: 1 },
            { name: 'Playtime Certificate', pending: 0 },
        ]);

        stub.env.TRUSTED_SHOP_REPORTERS = `${stub.env.TRUSTED_SHOP_REPORTERS},${other.split('.', 1)[0]}`;
        await post(trusted, { items: [CERTIFICATE] });
        expect(await placesOf('Nerchius Poop')).toEqual([{ x: 100, y: 70, z: -1204, world: 'overworld' }]);
    });

    test('a trusted place replaces the ones within eight blocks; each item keeps its ten newest', async () => {
        const token = await moduleToken();
        await post(token, { items: [at(812)] });
        await post(token, { items: [at(818)] });
        expect(await placesOf('Nerchius Poop')).toEqual([{ x: 818, y: 70, z: -1204, world: 'overworld' }]);

        for (let index = 0; index < 12; index++) {
            await post(token, { items: [at(index * 100, 5000)] });
        }
        expect(await placesOf('Nerchius Poop')).toHaveLength(10);
    });

    test('items that aren\'t the server\'s are left out; a report of only those is refused', async () => {
        const token = await moduleToken();
        const plain = { type: 'DIAMOND_SWORD', enchant: { 'minecraft:sharpness': 5 } };

        expect(await status(token, { items: [plain, CERTIFICATE] })).toBe(204);
        const items = await published();
        expect(items.map(item => item.type)).toEqual(['PAPER']);
        expect(await status(token, { items: [plain] })).toBe(400);
    });
});

describe('collectableKey', () => {
    test('the same item in any enchantment or effect order is one item; another name or effect is another', async () => {
        const item = { type: 'PAPER', name: 'A', lore: [], enchant: { 'minecraft:b': 1, 'minecraft:a': 2 }, effects: [] };
        expect(await collectableKey(item)).toBe(await collectableKey({ ...item, enchant: { 'minecraft:a': 2, 'minecraft:b': 1 } }));
        expect(await collectableKey(item)).not.toBe(await collectableKey({ ...item, name: 'B' }));

        const a = { id: 'minecraft:haste', amplifier: 0, duration: 60 };
        const b = { id: 'minecraft:instant_damage', amplifier: 2, duration: 220 };
        const potion = { type: 'POTION', name: 'Brew', lore: [], enchant: {}, effects: [b, a] };
        expect(await collectableKey(potion)).toBe(await collectableKey({ ...potion, effects: [a, b] }));
        expect(await collectableKey(potion)).not.toBe(await collectableKey({ ...potion, effects: [a] }));
    });
});
