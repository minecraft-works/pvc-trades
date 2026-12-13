import { describe, expect, test } from 'vitest';

import { allowedOrigin, conditional, corsHeaders, error, json, matchesEtag, readBody, sha1Hex } from './http.js';

const SITE = 'https://minecraft-works.github.io';

/**
 * An answer with an entity tag
 * @returns Response
 */
function tagged(): Response {
    return new Response('body', { headers: { 'ETag': '"abc"', 'Cache-Control': 'public, max-age=60' } });
}

/**
 * A GET request
 * @param ifNoneMatch - Its If-None-Match, if any
 * @returns Request
 */
function asking(ifNoneMatch?: string): Request {
    return new Request('https://w.test/', ifNoneMatch === undefined ? {} : { headers: { 'If-None-Match': ifNoneMatch } });
}

/**
 * A POST request
 * @param body - Body
 * @param headers - Headers
 * @returns Request
 */
function post(body: string, headers: Record<string, string> = {}): Request {
    return new Request('https://w.test/', { method: 'POST', body, headers });
}

describe('CORS', () => {
    test('echoes an allowlisted origin only, and always varies on Origin', () => {
        const allowList = `${SITE}, http://localhost:5173`;
        const from = (origin?: string) => new Request('https://w.test/', origin === undefined ? {} : { headers: { Origin: origin } });

        expect(allowedOrigin(from('http://localhost:5173'), allowList)).toBe('http://localhost:5173');
        expect(allowedOrigin(from('https://evil.test'), allowList)).toBeUndefined();
        expect(allowedOrigin(from(), allowList)).toBeUndefined();
        expect(corsHeaders(SITE, { 'Access-Control-Expose-Headers': 'Date' }))
            .toEqual({ 'Vary': 'Origin', 'Access-Control-Allow-Origin': SITE, 'Access-Control-Expose-Headers': 'Date' });
        expect(corsHeaders(undefined, { 'Access-Control-Expose-Headers': 'Date' })).toEqual({ Vary: 'Origin' });
    });
});

describe('answers', () => {
    test('an error is JSON that no cache keeps, whatever headers it is given', async () => {
        const response = error(404, 'Not found', { 'Cache-Control': 'public, max-age=60', 'Vary': 'Origin' });

        expect(response.status).toBe(404);
        expect(Object.fromEntries(response.headers)).toEqual({ 'cache-control': 'no-store', 'content-type': 'application/json', 'vary': 'Origin' });
        expect(await response.json()).toEqual({ error: 'Not found' });
    });

    test('JSON answers 200 unless told otherwise', async () => {
        const response = json({ a: 1 }, { headers: { 'Cache-Control': 'public, max-age=60' } });

        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=60');
        expect(await response.text()).toBe('{"a":1}');
    });
});

describe('entity tags', () => {
    test('compare weakly, in a list, as Cloudflare weakens them when compressing', () => {
        expect(matchesEtag(asking('"abc"'), '"abc"')).toBe(true);
        expect(matchesEtag(asking('W/"abc"'), '"abc"')).toBe(true);
        expect(matchesEtag(asking('"x", W/"abc"'), 'W/"abc"')).toBe(true);
        expect(matchesEtag(asking('"x"'), '"abc"')).toBe(false);
        expect(matchesEtag(asking(), '"abc"')).toBe(false);
    });

    test('a current copy gets 304 with the answer\'s headers and the added ones; another copy the answer', async () => {
        const current = conditional(asking('"abc"'), tagged(), { Vary: 'Origin' });
        const outdated = conditional(asking('"old"'), tagged(), { Vary: 'Origin' });

        expect(current.status).toBe(304);
        expect(await current.text()).toBe('');
        expect(Object.fromEntries(current.headers)).toEqual({ 'etag': '"abc"', 'cache-control': 'public, max-age=60', 'vary': 'Origin', 'content-type': 'text/plain;charset=UTF-8' });
        expect(outdated.status).toBe(200);
        expect(await outdated.text()).toBe('body');
        expect(outdated.headers.get('Vary')).toBe('Origin');
    });

    test('an answer without a tag is passed on, whatever the request asks', () => {
        expect(conditional(asking('"abc"'), new Response('x', { status: 400 })).status).toBe(400);
    });

    test('SHA-1 digests are lowercase hex', async () => {
        expect(await sha1Hex('abc')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    });
});

describe('readBody', () => {
    test('reads a body up to the cap, counting bytes, not characters', async () => {
        expect(await readBody(post('héllo'), 6)).toEqual({ ok: true, text: 'héllo' });
        expect(await readBody(post('héllo'), 5)).toEqual({ ok: false, status: 413 });
        expect(await readBody(new Request('https://w.test/'), 5)).toEqual({ ok: true, text: '' });
    });

    test('answers 413 for a declared or a real size above the cap, whatever Content-Length says', async () => {
        expect(await readBody(post('{}', { 'Content-Length': '100' }), 10)).toEqual({ ok: false, status: 413 });
        expect(await readBody(post('x'.repeat(100), { 'Content-Length': '1' }), 10)).toEqual({ ok: false, status: 413 });
    });
});
