import { describe, expect, test, vi } from 'vitest';

import { createD1Client } from './d1-client.js';

const OPTIONS = { accountId: 'acc', databaseId: 'db-1', token: 'secret' };

function reply(body: unknown, status = 200): Response {
    return Response.json(body, { status });
}

describe('createD1Client', () => {
    test('posts the statement and its parameters with the token, and returns the rows', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(reply({ success: true, errors: [], result: [{ results: [{ n: 1 }] }] })));
        const client = createD1Client({ ...OPTIONS, fetch: send });

        const rows = await client.query('SELECT ?1 AS n', [1]);

        expect(rows).toEqual([{ n: 1 }]);
        const [url, init] = send.mock.calls[0] ?? [];
        expect(url).toBe('https://api.cloudflare.com/client/v4/accounts/acc/d1/database/db-1/query');
        expect(init?.method).toBe('POST');
        expect(init?.headers).toMatchObject({ Authorization: 'Bearer secret' });
        expect(typeof init?.body === 'string' ? JSON.parse(init.body) : undefined).toEqual({ sql: 'SELECT ?1 AS n', params: [1] });
    });

    test('rejects with the API errors when the statement fails', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(reply({ success: false, errors: [{ code: 7500, message: 'no such table: pair' }] }, 400)));

        await expect(createD1Client({ ...OPTIONS, fetch: send }).query('SELECT * FROM pair'))
            .rejects.toThrow('D1 query failed (HTTP 400): no such table: pair');
    });

    test('rejects an unexpected response', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response('<html>', { status: 502 })));

        await expect(createD1Client({ ...OPTIONS, fetch: send }).query('SELECT 1')).rejects.toThrow('unexpected response');
    });
});
