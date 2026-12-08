import { describe, expect, test } from 'vitest';

import { createD1Stub } from '../../tests/helpers/d1-stub.js';
import worker from './index.js';

const SITE = 'https://minecraft-works.github.io';
const TS = 1_800_000_000 - (1_800_000_000 % 3600);

function setup(): { database: ReturnType<typeof createD1Stub>; env: { DB: ReturnType<typeof createD1Stub>; ALLOWED_ORIGINS: string } } {
    const database = createD1Stub(new URL('migrations', import.meta.url));
    return { database, env: { DB: database, ALLOWED_ORIGINS: SITE } };
}

function request(path = '/shop-deals', headers: Record<string, string> = {}): Request {
    return new Request(`https://pvc-history.test${path}`, { headers });
}

describe('GET /shop-deals', () => {
    test('answers an empty document before the first snapshot with shop deals', async () => {
        const { env } = setup();

        const response = await worker.fetch(request(), env);

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual({ v: 1, at: 0, shops: [] });
    });

    test('serves the stored document as is, with an entity tag per snapshot, also without an Origin (the mod)', async () => {
        const { database, env } = setup();
        const body = '{"v":1,"at":1,"shops":[{"x":1,"y":2,"z":3,"world":"overworld","offers":[]}]}';
        database.exec(`INSERT INTO shop_deals(id, ts, body) VALUES (1, ${String(TS)}, '${body}')`);

        const response = await worker.fetch(request(), env);

        expect(response.status).toBe(200);
        await expect(response.text()).resolves.toBe(body);
        expect(response.headers.get('ETag')).toBe(`"${String(TS)}-d1"`);
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=600, stale-while-revalidate=3600');
        expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    });

    test('answers 304 to a current entity tag, also a weak one', async () => {
        const { database, env } = setup();
        database.exec(`INSERT INTO shop_deals(id, ts, body) VALUES (1, ${String(TS)}, '{"v":1,"at":1,"shops":[]}')`);

        const response = await worker.fetch(request('/shop-deals', { 'If-None-Match': `W/"${String(TS)}-d1"` }), env);

        expect(response.status).toBe(304);
    });

    test('a newer snapshot\'s document replaces the one served before', async () => {
        const { database, env } = setup();
        database.exec(`INSERT INTO shop_deals(id, ts, body) VALUES (1, ${String(TS)}, '{"v":1,"at":1,"shops":[]}')`);
        await worker.fetch(request(), env);
        database.exec(`UPDATE shop_deals SET ts = ${String(TS + 3600)}, body = '{"v":1,"at":2,"shops":[]}'`);

        const response = await worker.fetch(request(), env);

        await expect(response.json()).resolves.toEqual({ v: 1, at: 2, shops: [] });
    });

    test('takes no query', async () => {
        const { env } = setup();

        const response = await worker.fetch(request('/shop-deals?x=1'), env);

        expect(response.status).toBe(400);
    });
});
