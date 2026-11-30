import { describe, expect, test } from 'vitest';

import { isPrecached, versionOf } from './vite-plugin-pwa.js';

const BUILD = new Map<string, string | Uint8Array>([
    ['index.html', '<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src \'self\'">'],
    ['assets/index-abc123.js', 'console.log(1)'],
    ['config.json', '{"dataRefreshMs":60000}'],
]);

describe('versionOf', () => {
    test('is the same for the same files, whatever their order', () => {
        const reversed = new Map([...BUILD].toReversed());
        expect(versionOf(reversed)).toBe(versionOf(BUILD));
        expect(versionOf(BUILD)).toMatch(/^[\da-f]{10}$/);
    });

    test('changes when only index.html changes (CSP, meta, markup)', () => {
        const changed = new Map(BUILD).set('index.html', '<!DOCTYPE html><meta name="theme-color" content="#000">');
        expect(versionOf(changed)).not.toBe(versionOf(BUILD));
    });

    test('changes with the content of any file, also one with a hashed name', () => {
        const changed = new Map(BUILD).set('assets/index-abc123.js', 'console.log(2)');
        expect(versionOf(changed)).not.toBe(versionOf(BUILD));
    });

    test('changes when a file is renamed, added or removed', () => {
        const renamed = new Map(BUILD);
        renamed.delete('config.json');
        expect(versionOf(renamed)).not.toBe(versionOf(BUILD));
        expect(versionOf(new Map(renamed).set('settings.json', '{"dataRefreshMs":60000}'))).not.toBe(versionOf(BUILD));
        expect(versionOf(new Map(BUILD).set('icons/app-192.png', new Uint8Array([1, 2, 3])))).not.toBe(versionOf(BUILD));
    });

    test('text and the same bytes give the same version', () => {
        const bytes = new Map(BUILD).set('config.json', new TextEncoder().encode('{"dataRefreshMs":60000}'));
        expect(versionOf(bytes)).toBe(versionOf(BUILD));
    });

    test('content cannot pass for a file boundary', () => {
        const one = new Map([['a', 'xy']]);
        const two = new Map([['a', 'x'], ['y', '']]);
        expect(versionOf(one)).not.toBe(versionOf(two));
    });
});

describe('isPrecached', () => {
    test('leaves out source maps, Vite metadata, the shop data and the service worker', () => {
        expect(isPrecached('assets/index-abc123.js')).toBe(true);
        expect(isPrecached('index.html')).toBe(true);
        expect(isPrecached('assets/index-abc123.js.map')).toBe(false);
        expect(isPrecached('.vite/manifest.json')).toBe(false);
        expect(isPrecached('data.json')).toBe(false);
        expect(isPrecached('sw.js')).toBe(false);
    });
});
