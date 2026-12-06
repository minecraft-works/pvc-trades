import { describe, expect, test, vi } from 'vitest';

import { createD1Client } from './d1-client.js';
import { D1_REQUEST } from './job-constants.js';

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

    test('rejects with the API errors when the statement fails, without retrying', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(reply({ success: false, errors: [{ code: 7500, message: 'no such table: pair' }] }, 400)));
        const sleep = vi.fn((_ms: number) => Promise.resolve());

        await expect(createD1Client({ ...OPTIONS, fetch: send, sleep }).query('SELECT * FROM pair'))
            .rejects.toThrow('D1 query failed (HTTP 400): no such table: pair');
        expect(send).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    test('does not retry a failure reported with HTTP 200', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(reply({ success: false, errors: [{ message: 'syntax error' }] })));

        await expect(createD1Client({ ...OPTIONS, fetch: send }).query('SELEC 1')).rejects.toThrow('syntax error');
        expect(send).toHaveBeenCalledTimes(1);
    });

    test('rejects an unexpected response once it has tried again', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response('<html>', { status: 502 })));

        await expect(createD1Client({ ...OPTIONS, fetch: send, sleep: () => Promise.resolve() }).query('SELECT 1')).rejects.toThrow('unexpected response');
        expect(send).toHaveBeenCalledTimes(D1_REQUEST.MAX_ATTEMPTS);
    });

    test.each([
        ['a network error', () => Promise.reject(new TypeError('fetch failed'))],
        ['HTTP 429', () => Promise.resolve(reply({ success: false, errors: [{ message: 'rate limited' }] }, 429))],
        ['HTTP 503', () => Promise.resolve(new Response('unavailable', { status: 503 }))],
    ])('retries after %s and returns the later answer', async (_name, failure) => {
        const send = vi.fn<typeof fetch>()
            .mockImplementationOnce(failure)
            .mockImplementationOnce(failure)
            .mockResolvedValue(reply({ success: true, errors: [], result: [{ results: [{ n: 1 }] }] }));
        const sleep = vi.fn((_ms: number) => Promise.resolve());

        const rows = await createD1Client({ ...OPTIONS, fetch: send, sleep, random: () => 1 }).query('SELECT 1 AS n');

        expect(rows).toEqual([{ n: 1 }]);
        expect(send).toHaveBeenCalledTimes(3);
        // Exponential backoff: the jitter source at its maximum waits the full ceiling, which doubles
        expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([D1_REQUEST.RETRY_BASE_MS, D1_REQUEST.RETRY_BASE_MS * 2]);
    });

    test('jitters the wait between zero and the ceiling', async () => {
        const send = vi.fn<typeof fetch>()
            .mockResolvedValueOnce(new Response('', { status: 500 }))
            .mockResolvedValue(reply({ success: true, result: [] }));
        const sleep = vi.fn((_ms: number) => Promise.resolve());

        await createD1Client({ ...OPTIONS, fetch: send, sleep, random: () => 0.5 }).query('SELECT 1');

        expect(sleep).toHaveBeenCalledWith(D1_REQUEST.RETRY_BASE_MS / 2);
    });

    test('waits as long as Retry-After says, up to the cap', async () => {
        const send = vi.fn<typeof fetch>()
            .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '3' } }))
            .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '3600' } }))
            .mockResolvedValue(reply({ success: true, result: [] }));
        const sleep = vi.fn((_ms: number) => Promise.resolve());

        await createD1Client({ ...OPTIONS, fetch: send, sleep }).query('SELECT 1');

        expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([3000, D1_REQUEST.RETRY_MAX_MS]);
    });

    test('gives up with the last failure after the attempts are used', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')));

        await expect(createD1Client({ ...OPTIONS, fetch: send, sleep: () => Promise.resolve() }).query('SELECT 1'))
            .rejects.toThrow(`fetch failed (gave up after ${String(D1_REQUEST.MAX_ATTEMPTS)} tries)`);
        expect(send).toHaveBeenCalledTimes(D1_REQUEST.MAX_ATTEMPTS);
    });

    test('gives each request a timeout signal', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(reply({ success: true, result: [] })));

        await createD1Client({ ...OPTIONS, fetch: send }).query('SELECT 1');

        expect(send.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    });

    test('a batch is one request with every statement, and an empty batch sends nothing', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(reply({ success: true, result: [{ results: [] }, { results: [] }] })));
        const client = createD1Client({ ...OPTIONS, fetch: send });

        await client.batch([]);
        await client.batch([{ sql: 'DELETE FROM a WHERE x = ?1', parameters: [1] }, { sql: 'DELETE FROM b' }]);

        expect(send).toHaveBeenCalledTimes(1);
        const init = send.mock.calls[0]?.[1];
        expect(typeof init?.body === 'string' ? JSON.parse(init.body) : undefined)
            .toEqual({ batch: [{ sql: 'DELETE FROM a WHERE x = ?1', params: [1] }, { sql: 'DELETE FROM b', params: [] }] });
    });

    test('a batch that fails with an SQL error rejects without retrying', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(reply({ success: false, errors: [{ message: 'no such table: x' }] }, 400)));

        await expect(createD1Client({ ...OPTIONS, fetch: send }).batch([{ sql: 'DELETE FROM x' }])).rejects.toThrow('no such table: x');
        expect(send).toHaveBeenCalledTimes(1);
    });
});
