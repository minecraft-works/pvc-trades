import { describe, expect, test } from 'vitest';

import { createD1Stub } from '../../tests/helpers/d1-stub.js';
import worker from './index.js';

const SITE = 'https://minecraft-works.github.io';
const TS = 1_800_000_000 - (1_800_000_000 % 3600);

function setup(): { database: ReturnType<typeof createD1Stub>; env: { DB: ReturnType<typeof createD1Stub>; ALLOWED_ORIGINS: string } } {
    const database = createD1Stub(new URL('migrations', import.meta.url));
    return { database, env: { DB: database, ALLOWED_ORIGINS: SITE } };
}

function request(path = '/market-prices', headers: Record<string, string> = {}): Request {
    return new Request(`https://pvc-history.test${path}`, { headers });
}

describe('GET /market-prices', () => {
    test('answers an empty document before the first snapshot writes market prices', async () => {
        const { env } = setup();

        const response = await worker.fetch(request(), env);

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual({ v: 1, at: 0, prices: {} });
    });

    test('serves the stored document as is, with an entity tag per snapshot and CORS for allowed origins', async () => {
        const { database, env } = setup();
        const body = '{"v":1,"at":1,"prices":{"playtime certificate [efficiency 1]|diamond":144.9}}';
        database.exec(`INSERT INTO market_prices(id, ts, body, state) VALUES (1, ${String(TS)}, '${body}', '{}')`);

        const response = await worker.fetch(request('/market-prices', { Origin: SITE }), env);

        expect(response.status).toBe(200);
        await expect(response.text()).resolves.toBe(body);
        expect(response.headers.get('ETag')).toBe(`"${String(TS)}-m1"`);
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=600, stale-while-revalidate=3600');
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
    });

    test('answers 304 to a current entity tag, also a weak one', async () => {
        const { database, env } = setup();
        database.exec(`INSERT INTO market_prices(id, ts, body, state) VALUES (1, ${String(TS)}, '{"v":1,"at":1,"prices":{}}', '{}')`);

        const response = await worker.fetch(request('/market-prices', { 'If-None-Match': `W/"${String(TS)}-m1"` }), env);

        expect(response.status).toBe(304);
    });

    test('a newer snapshot replaces the cached document', async () => {
        const { database, env } = setup();
        database.exec(`INSERT INTO market_prices(id, ts, body, state) VALUES (1, ${String(TS)}, '{"v":1,"at":1,"prices":{}}', '{}')`);
        await worker.fetch(request(), env);
        database.exec(`UPDATE market_prices SET ts = ${String(TS + 3600)}, body = '{"v":1,"at":2,"prices":{"a|b":10}}'`);

        const response = await worker.fetch(request(), env);

        await expect(response.json()).resolves.toEqual({ v: 1, at: 2, prices: { 'a|b': 10 } });
    });

    test('takes no query', async () => {
        const { env } = setup();

        const response = await worker.fetch(request('/market-prices?x=1'), env);

        expect(response.status).toBe(400);
    });
});
