import { describe, expect, test } from 'vitest';

import { bearerToken, emptyResponse, internalRequest, jsonResponse, readJson } from './http.js';

const post = (body: BodyInit | null, headers: Record<string, string> = {}): Request => new Request('https://pvc-sync.test/accounts', { body, headers, method: 'POST' });

describe('answers', () => {
    test('JSON and empty answers are never cached', async () => {
        const json = jsonResponse(201, { ok: true });
        expect([json.status, json.headers.get('Cache-Control'), json.headers.get('Content-Type'), await json.text()]).toEqual([201, 'no-store', 'application/json', '{"ok":true}']);

        const empty = emptyResponse(204);
        expect([empty.status, empty.headers.get('Cache-Control'), await empty.text()]).toEqual([204, 'no-store', '']);
    });
});

describe('JSON bodies', () => {
    test('are read up to the cap', async () => {
        expect(await readJson(post('{"name":"x"}'))).toEqual({ value: { name: 'x' } });
        expect(await readJson(post(JSON.stringify({ pad: 'x'.repeat(100) })), 50)).toBeUndefined();
    });

    test('a body that says it is too large is not read', async () => {
        expect(await readJson(post('{}', { 'Content-Length': '999999' }), 50)).toBeUndefined();
    });

    test('no body, or one that is not JSON, is undefined', async () => {
        expect(await readJson(post(null))).toBeUndefined();
        expect(await readJson(post('{'))).toBeUndefined();
    });
});

describe('tokens', () => {
    test('come only from Authorization: Bearer', () => {
        expect(bearerToken(post(null, { Authorization: 'Bearer abc.def ' }))).toBe('abc.def');
        expect(bearerToken(post(null, { Authorization: 'Basic abc' }))).toBeUndefined();
        expect(bearerToken(post(null))).toBeUndefined();
    });
});

describe('requests to a Durable Object', () => {
    test('get an internal URL with the path, method and body', async () => {
        const request = internalRequest('/devices/abc', { method: 'DELETE', headers: { Authorization: 'Bearer t' } });

        expect([request.url, request.method, request.headers.get('Authorization')]).toEqual(['https://sync.internal/devices/abc', 'DELETE', 'Bearer t']);
        expect(await internalRequest('/claim', { method: 'POST', body: '{"code":"X"}' }).text()).toBe('{"code":"X"}');
    });
});
