import { describe, expect, test } from 'vitest';

import { ANY_PATH, createRouter, type Route } from './router.js';

interface Context { readonly name: string }

const text = (body: string) => () => new Response(body);

const routes: readonly Route<Context>[] = [
    { method: 'GET', path: '/items', handle: text('list') },
    { method: 'POST', path: '/items', handle: text('create') },
    { method: 'GET', path: /^\/items\/(?<id>\d+)$/u, handle: (_request, context, parameters) => new Response(`${context.name} ${parameters['id'] ?? ''}`) },
    { method: 'GET', path: /\/loose/u, handle: text('loose') },
];

const route = createRouter(routes, {
    notFound: () => new Response('not found', { status: 404 }),
    methodNotAllowed: () => new Response(undefined, { status: 405, headers: { Allow: 'GET, POST' } }),
});

async function answer(method: string, path: string): Promise<string> {
    const response = await route(new Request(`https://w.test${path}`, { method }), { name: 'item' });
    return `${String(response.status)} ${await response.text()}`;
}

describe('router', () => {
    test('answers with the route of the path and method, with the path\'s named groups', async () => {
        expect(await answer('GET', '/items')).toBe('200 list');
        expect(await answer('POST', '/items')).toBe('200 create');
        expect(await answer('GET', '/items/42')).toBe('200 item 42');
    });

    test('an unknown path is not found; a known one with another method is not allowed', async () => {
        expect(await answer('GET', '/other')).toBe('404 not found');
        expect(await answer('DELETE', '/items')).toBe('405 ');
        expect(await answer('GET', '/items/x')).toBe('404 not found');
    });

    test('a RegExp path must match the whole path', async () => {
        expect(await answer('GET', '/loose')).toBe('200 loose');
        expect(await answer('GET', '/a/loose/b')).toBe('404 not found');
    });

    test('takes the first route that matches, so a catch-all goes last', async () => {
        const catchAll = createRouter<Context>([
            { method: 'GET', path: '/one', handle: text('one') },
            { method: 'GET', path: ANY_PATH, handle: text('any') },
        ], { notFound: text('none'), methodNotAllowed: text('not allowed') });
        const respond = async (path: string, method = 'GET') => {
            const response = await catchAll(new Request(`https://w.test${path}`, { method }), { name: '' });
            return response.text();
        };

        expect(await respond('/one')).toBe('one');
        expect(await respond('/two/three')).toBe('any');
        expect(await respond('/two', 'PUT')).toBe('not allowed');
    });
});
