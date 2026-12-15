import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, test } from 'vitest';

import { createSyncWorkerStub, type SyncWorkerStub } from '../../../tests/helpers/sync-worker-stub.js';

const example = (name: string): string => readFileSync(new URL(`../../../docs/sync-protocol/examples/${name}`, import.meta.url), 'utf8');

let stub: SyncWorkerStub;

async function token(kind: 'web' | 'mod', trusted: boolean): Promise<string> {
    const response = await stub.fetch('/accounts', { method: 'POST', body: JSON.stringify({ kind, name: 'Device' }) });
    const { token: value } = await response.json() as { token: string };
    if (trusted) { stub.env.TRUSTED_SHOP_REPORTERS = [stub.env.TRUSTED_SHOP_REPORTERS, value.split('.', 1)[0]].filter(Boolean).join(','); }
    return value;
}

function send(method: string, path: string, value: string, body?: string): Promise<Response> {
    return stub.fetch(path, { method, headers: { Authorization: `Bearer ${value}` }, ...(body !== undefined && { body }) });
}

async function statusOf(response: Promise<Response>): Promise<number> {
    const answer = await response;
    return answer.status;
}

beforeEach(() => {
    stub = createSyncWorkerStub();
});

describe('the mod\'s map art reports', () => {
    test('each report route takes the protocol\'s example: 204 from a trusted account, 202 pending from another', async () => {
        const trusted = await token('mod', true);
        const stranger = await token('mod', false);

        expect(await statusOf(send('POST', '/map-art', trusted, example('http-map-art.json')))).toBe(204);
        expect(await statusOf(send('POST', '/map-art', stranger, example('http-map-art-unlinked.json')))).toBe(202);
        expect(await statusOf(send('POST', '/map-art/seen', trusted, example('http-map-art-seen.json')))).toBe(204);
        expect(await statusOf(send('POST', '/map-art/bundles', trusted, example('http-map-art-bundles.json')))).toBe(204);
        expect(await statusOf(send('POST', '/map-art/bundles', stranger, example('http-map-art-bundles.json')))).toBe(202);
    });

    test('a browser may only send a piece, and only a trusted account\'s', async () => {
        const browser = await token('web', false);

        expect(await statusOf(send('POST', '/map-art', browser, example('http-map-art.json')))).toBe(403);
        expect(await statusOf(send('POST', '/map-art/piece', browser, example('http-map-art-piece.json')))).toBe(403);
    });

    test('a body above its cap is invalid', async () => {
        const trusted = await token('mod', true);

        expect(await statusOf(send('POST', '/map-art/seen', trusted, JSON.stringify({ pictures: [], pad: 'x'.repeat(20_000) })))).toBe(400);
    });
});

describe('edits by hand', () => {
    test('groups: a trusted account moves maps into a group and ungroups it; anyone else is refused', async () => {
        const trusted = await token('web', true);
        const stranger = await token('mod', false);
        await send('POST', '/map-art', await token('mod', true), example('http-map-art.json'));
        const hash = (JSON.parse(example('http-map-art-piece.json')) as { cells: { hash: string }[] }).cells[0]?.hash ?? '';
        const move = JSON.stringify({ maps: [hash], to: 'sunsets1' });

        expect(await statusOf(send('POST', '/map-art/groups', stranger, move))).toBe(403);
        expect(await statusOf(send('POST', '/map-art/groups', trusted, '{"maps":[]}'))).toBe(400);
        expect(await statusOf(send('POST', '/map-art/groups', trusted, move))).toBe(204);
        expect(await statusOf(send('DELETE', '/map-art/groups/sunsets1', trusted))).toBe(204);
        expect(await statusOf(send('DELETE', '/map-art/groups/sunsets1', trusted))).toBe(404);
    });
});
