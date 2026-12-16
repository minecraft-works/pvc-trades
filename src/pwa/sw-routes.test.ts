import { describe, expect, test } from 'vitest';

import { SERVICE_WORKER } from '../constants/pwa.js';
import { classifyRequest, notificationTarget, obsoleteCaches, pathInScope, type RouteContext, shellCacheName } from './sw-routes.js';

const SCOPE = 'https://minecraft-works.github.io/pvc-trades/';
const CONTEXT: RouteContext = {
    scope: SCOPE,
    shopsUrl: 'https://pvc-shops.minecraft-works.workers.dev/',
    precache: new Set(['index.html', 'config.json', 'assets/index-abc123.js', 'icons/app-192.png']),
};

function route(url: string, init: { method?: string; mode?: string } = {}): string {
    return classifyRequest({ url, method: init.method ?? 'GET', mode: init.mode ?? 'cors' }, CONTEXT);
}

describe('classifyRequest', () => {
    test('opening the app is a navigation, with any query or fragment', () => {
        expect(route(SCOPE, { mode: 'navigate' })).toBe('navigation');
        expect(route(`${SCOPE}?buy=elytra&give=diamond`, { mode: 'navigate' })).toBe('navigation');
        expect(route(`${SCOPE}index.html#cart`, { mode: 'navigate' })).toBe('navigation');
    });

    test('navigating to another page under the scope or another site is passed through', () => {
        expect(route(`${SCOPE}config.json`, { mode: 'navigate' })).toBe('passthrough');
        expect(route('https://minecraft-works.github.io/other-app/', { mode: 'navigate' })).toBe('passthrough');
        expect(route('https://minecraft-works.github.io/pvc-trades', { mode: 'navigate' })).toBe('passthrough');
    });

    test('precached files of this version are shell, other files under the scope are not', () => {
        expect(route(`${SCOPE}assets/index-abc123.js`)).toBe('shell');
        expect(route(`${SCOPE}config.json`)).toBe('shell');
        expect(route(`${SCOPE}icons/app-192.png`, { mode: 'no-cors' })).toBe('shell');
        expect(route(`${SCOPE}assets/index-old999.js`)).toBe('passthrough');
        expect(route(`${SCOPE}sw.js`)).toBe('passthrough');
    });

    test('the shops Worker is shop data, with or without a query', () => {
        expect(route('https://pvc-shops.minecraft-works.workers.dev/')).toBe('shops');
        expect(route('https://pvc-shops.minecraft-works.workers.dev/?t=1')).toBe('shops');
    });

    test('data.json next to the app (localhost, preview) is shop data', () => {
        expect(route(`${SCOPE}data.json`)).toBe('shops');
        expect(classifyRequest(
            { url: 'http://localhost:4173/pvc-trades/data.json', method: 'GET', mode: 'cors' },
            { ...CONTEXT, scope: 'http://localhost:4173/pvc-trades/' },
        )).toBe('shops');
    });

    test('a same-path file on another origin is not the app or its data', () => {
        expect(route('https://evil.example/pvc-trades/config.json')).toBe('passthrough');
        expect(route('https://evil.example/pvc-trades/data.json')).toBe('passthrough');
    });

    test('endpoints of the live and optional features are always passed through', () => {
        const passthrough = [
            // Map tiles: no CORS, the browser's HTTP cache keeps them (ADR-009, ADR-010)
            'https://web.peacefulvanilla.club/maps/tiles/minecraft_overworld/3/0_0.png',
            // Live players, polled and streamed (Server-Sent Events)
            'https://pvc-players.minecraft-works.workers.dev/',
            'https://pvc-players.minecraft-works.workers.dev/stream',
            `${SCOPE}api/players`,
            // Price history
            'https://pvc-history.minecraft-works.workers.dev/history?item=elytra',
            'https://pvc-history.minecraft-works.workers.dev/trends',
            // Map art: the index, and pictures the browser's HTTP cache keeps for good (ADR-049)
            'https://pvc-history.minecraft-works.workers.dev/map-art',
            `https://pvc-history.minecraft-works.workers.dev/map-art/${'a'.repeat(64)}`,
            'https://pvc-history.minecraft-works.workers.dev/map-art/signatures',
            'https://pvc-history.minecraft-works.workers.dev/map-art/groups',
            // Telemetry (also never cached as a GET)
            'https://pvc-telemetry.minecraft-works.workers.dev/collect',
            // Device sync: the device list (the socket and the POSTs never reach the service worker's cache)
            'https://pvc-sync.minecraft-works.workers.dev/devices',
            // Item textures (ADR-057): byte ranges of Mojang's jar, its copy file by file, and their index
            'https://piston-data.mojang.com/v1/objects/2dc72797acbc1b63fc16a11c4ac393605f453754/client.jar',
            'https://assets.mcasset.cloud/26.2/assets/minecraft/textures/item/book.png',
            `${SCOPE}item-textures.json`,
        ];
        for (const url of passthrough) {
            expect(route(url), url).toBe('passthrough');
        }
    });

    test('anything but GET is passed through, even to the app or its data', () => {
        expect(route('https://pvc-telemetry.minecraft-works.workers.dev/collect', { method: 'POST' })).toBe('passthrough');
        expect(route(`${SCOPE}config.json`, { method: 'POST' })).toBe('passthrough');
        expect(route('https://pvc-shops.minecraft-works.workers.dev/', { method: 'HEAD' })).toBe('passthrough');
    });

    test('an unusable shops URL only disables the shops route', () => {
        const context = { ...CONTEXT, shopsUrl: '' };
        expect(classifyRequest({ url: 'https://pvc-shops.minecraft-works.workers.dev/', method: 'GET', mode: 'cors' }, context)).toBe('passthrough');
        expect(classifyRequest({ url: `${SCOPE}config.json`, method: 'GET', mode: 'cors' }, context)).toBe('shell');
    });
});

describe('pathInScope', () => {
    test('is the path below the scope, or undefined outside it', () => {
        expect(pathInScope(`${SCOPE}assets/a.js?v=1`, SCOPE)).toBe('assets/a.js');
        expect(pathInScope(SCOPE, SCOPE)).toBe('');
        expect(pathInScope('https://minecraft-works.github.io/', SCOPE)).toBeUndefined();
    });
});

describe('shell caches', () => {
    test('are named by version, and activating one deletes only the other shells', () => {
        expect(shellCacheName('abc')).toBe(`${SERVICE_WORKER.SHELL_CACHE_PREFIX}abc`);
        const names = [shellCacheName('old'), shellCacheName('new'), SERVICE_WORKER.DATA_CACHE, 'some-other-app'];
        expect(obsoleteCaches(names, 'new')).toEqual([shellCacheName('old')]);
    });
});

describe('notificationTarget', () => {
    test('opens the notification URL when it is a page of the app', () => {
        expect(notificationTarget({ url: `${SCOPE}?buy=elytra` }, SCOPE)).toBe(`${SCOPE}?buy=elytra`);
        expect(notificationTarget({ url: '?buy=elytra' }, SCOPE)).toBe(`${SCOPE}?buy=elytra`);
    });

    test('opens the app itself for other sites, other schemes or missing data', () => {
        expect(notificationTarget({ url: 'https://evil.example/pvc-trades/' }, SCOPE)).toBe(SCOPE);
        expect(notificationTarget({ url: 'javascript:alert(1)' }, SCOPE)).toBe(SCOPE);
        expect(notificationTarget({ url: 'https://minecraft-works.github.io/other-app/' }, SCOPE)).toBe(SCOPE);
        expect(notificationTarget({ url: 42 }, SCOPE)).toBe(SCOPE);
        expect(notificationTarget({ url: 'https://[broken' }, SCOPE)).toBe(SCOPE);
        expect(notificationTarget(undefined, SCOPE)).toBe(SCOPE);
        expect(notificationTarget('https://evil.example/', SCOPE)).toBe(SCOPE);
    });
});
