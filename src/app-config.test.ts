/**
 * Unit tests for src/app-config.ts
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, test } from 'vitest';

import { AppConfigGuard } from './app-config.js';
import { validate } from './guards.js';

// String constants to avoid duplication
const CONFIG_JSON = 'config.json';

describe('config.json file validation', () => {
    test('dataUrl points to remote API, not a local file', async () => {
        const raw = await readFile(path.resolve(__dirname, '..', 'public', CONFIG_JSON), 'utf8');
        const json: unknown = JSON.parse(raw);
        const config = validate(AppConfigGuard, json);
        expect(config).toBeDefined();
        expect(config?.dataUrl).toMatch(/^https?:\/\//);
        expect(config?.dataUrl).not.toMatch(/^\.[\\/]/);
        expect(config?.squaremap.worldMaxSpan).toEqual({
            overworld: 100_000,
            the_nether: 12_500,
            the_end: 25_000,
        });
    });

    test('trims the URLs, defaults the refresh interval and drops unknown keys', () => {
        const config = validate(AppConfigGuard, {
            dataUrl: 'https://example.com/data.json',
            squaremap: { baseUrl: ' https://example.com/maps ', playerRefreshMs: 1000 },
            analysis: { shopClusterDistance: 16, maxTransitiveIterations: 10, minIndependentShops: 3 },
            historyUrl: 'https://history.example.com ',
            extra: true,
        });
        expect(config).toEqual({
            dataUrl: 'https://example.com/data.json',
            dataRefreshMs: 60_000,
            squaremap: { baseUrl: 'https://example.com/maps', playerRefreshMs: 1000 },
            analysis: { shopClusterDistance: 16, maxTransitiveIterations: 10, minIndependentShops: 3 },
            historyUrl: 'https://history.example.com',
        });
    });

    test('rejects a config with a URL that is not one', () => {
        expect(validate(AppConfigGuard, {
            dataUrl: 'https://example.com/data.json',
            squaremap: { baseUrl: 'maps', playerRefreshMs: 1000 },
            analysis: { shopClusterDistance: 16, maxTransitiveIterations: 10, minIndependentShops: 3 },
        })).toBeUndefined();
    });
});
