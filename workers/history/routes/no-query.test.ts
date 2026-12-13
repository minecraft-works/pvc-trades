import { describe, expect, test, vi } from 'vitest';

import { withoutQuery } from './no-query.js';

describe('withoutQuery', () => {
    test('answers a request without a query string, with its context and path parameters', async () => {
        const respond = vi.fn(() => new Response('ok'));
        const handle = withoutQuery<{ readonly name: string }>('trends', respond);
        const request = new Request('https://w.test/trends');

        const response = await handle(request, { name: 'context' }, { id: '1' });

        expect(await response.text()).toBe('ok');
        expect(respond).toHaveBeenCalledWith(request, { name: 'context' }, { id: '1' });
    });

    test('answers 400 that no cache keeps to any query string, without answering it', async () => {
        const respond = vi.fn(() => new Response('ok'));
        const handle = withoutQuery('trends', respond);

        for (const url of ['https://w.test/trends?v=2', 'https://w.test/trends?x']) {
            const response = await handle(new Request(url), {}, {});
            expect(response.status).toBe(400);
            expect(response.headers.get('Cache-Control')).toBe('no-store');
            expect(await response.json()).toEqual({ error: 'trends takes no query' });
        }
        expect(respond).not.toHaveBeenCalled();
    });
});
