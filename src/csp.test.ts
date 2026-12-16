import { readFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

const html = readFileSync('index.html', 'utf8');
const config = JSON.parse(readFileSync('public/config.json', 'utf8')) as {
    dataUrl: string;
    historyUrl: string;
    telemetryUrl: string;
    syncUrl: string;
    squaremap: { baseUrl: string };
};

function directive(name: string): string[] {
    const policy = /http-equiv="Content-Security-Policy" content="(?<policy>[^"]+)"/.exec(html)?.groups?.['policy'] ?? '';
    const found = policy.split(';').map(part => part.trim().split(/\s+/)).find(parts => parts[0] === name);
    return found?.slice(1) ?? [];
}

describe('index.html Content-Security-Policy', () => {
    test('allows tile images from the map server in config.json', () => {
        expect(directive('img-src')).toContain(new URL(config.squaremap.baseUrl).origin);
    });

    test('allows the shop data Worker in config.json to be fetched', () => {
        expect(directive('connect-src')).toContain(new URL(config.dataUrl).origin);
    });

    test('allows the history and telemetry Workers in config.json to be fetched', () => {
        expect(directive('connect-src')).toContain(new URL(config.historyUrl).origin);
        expect(directive('connect-src')).toContain(new URL(config.telemetryUrl).origin);
    });

    test('allows the sync Worker in config.json, for its requests and its WebSocket', () => {
        const origin = new URL(config.syncUrl).origin;
        expect(directive('connect-src')).toContain(origin);
        expect(directive('connect-src')).toContain(origin.replace(/^https:/u, 'wss:'));
    });

    test('allows the web app manifest and the service worker only from the site itself', () => {
        expect(directive('manifest-src')).toEqual(["'self'"]);
        expect(directive('worker-src')).toEqual(["'self'"]);
        // src/pwa/register.ts passes the service worker URL through this Trusted Types policy
        expect(directive('trusted-types')).toContain('service-worker');
    });

    test('allows the shop data worker script URL policy', () => {
        // src/data-loader/shop-processor.ts passes the worker URL through this Trusted Types policy
        expect(directive('trusted-types')).toContain('shop-data-worker');
    });

    test('allows the chain scan worker script URL policy', () => {
        // src/app/chains-data.ts passes the worker URL through this Trusted Types policy
        expect(directive('trusted-types')).toContain('chain-scan-worker');
    });

    test('allows the item texture hosts of public/item-textures.json to be fetched (ADR-057)', () => {
        const textures = JSON.parse(readFileSync('public/item-textures.json', 'utf8')) as { jar: string; mirror: string };
        for (const url of [textures.jar, textures.mirror]) {
            expect(directive('connect-src')).toContain(new URL(url).origin);
        }
    });

    test('allows no image or connection to arbitrary hosts', () => {
        for (const name of ['img-src', 'connect-src']) {
            expect(directive(name)).not.toContain('https:');
            expect(directive(name)).not.toContain('*');
        }
    });
});
