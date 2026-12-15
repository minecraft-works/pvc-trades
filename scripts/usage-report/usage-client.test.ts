import { describe, expect, test, vi } from 'vitest';

import { fetchUsage } from './usage-client.js';
import { GRAPHQL_URL } from './usage-query.js';

function answer(rows: unknown[]): Response {
    return Response.json({ data: { viewer: { accounts: [{ rows }] } }, errors: null });
}

describe('fetchUsage', () => {
    test('asks every dataset with the token, and keeps going when one fails', async () => {
        const send = vi.fn<typeof fetch>((_url, init) => {
            const body = typeof init?.body === 'string' ? init.body : '';
            if (body.includes('kvOperationsAdaptiveGroups')) { return Promise.resolve(new Response('denied', { status: 403 })); }
            if (body.includes('durableObjectsStorageGroups')) { return Promise.reject(new Error('timeout')); }
            return Promise.resolve(answer([{ sum: { requests: 3 } }]));
        });

        const results = await fetchUsage({ accountId: 'acc', token: 'secret', day: '2026-12-12', fetch: send });

        expect(send).toHaveBeenCalledTimes(8);
        const [url, init] = send.mock.calls[0] ?? [];
        expect(url).toBe(GRAPHQL_URL);
        expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer secret' } });
        expect(results.workers).toEqual({ ok: true, rows: [{ sum: { requests: 3 } }] });
        expect(results.kv).toEqual({ ok: false, error: 'HTTP 403' });
        expect(results.durableObjectsStorage).toEqual({ ok: false, error: 'timeout' });
    });
});
