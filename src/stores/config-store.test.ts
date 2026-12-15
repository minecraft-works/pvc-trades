/**
 * Unit tests for src/stores/config-store.ts
 */
import { describe, expect, test, vi } from 'vitest';

import { DEFAULT_CONFIG } from '../app-config.js';
import { setupTestStores } from '../test-fixtures.js';
import { getConfig } from './config-store.js';

// Mock fetch and load block conversions, core blocks and config before tests run
setupTestStores();

describe('config loading', () => {
    test('getConfig returns config', () => {
        const config = getConfig();
        expect(config.squaremap.baseUrl).toBe('https://test.example.com/maps');
    });

    test('config has analysis settings', () => {
        const config = getConfig();
        expect(config.analysis.shopClusterDistance).toBe(16);
        expect(config.analysis.maxTransitiveIterations).toBe(10);
        expect(config.analysis.minIndependentShops).toBe(3);
    });

    test('tells a listener once the config is loaded, and at once when it already is', async () => {
        vi.resetModules();
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ ...DEFAULT_CONFIG, syncUrl: 'https://sync.example.com/' }))));
        vi.stubGlobal('location', { hostname: 'example.org' });
        try {
            const { configStore: fresh } = await import('./config-store.js');
            const early = vi.fn(() => fresh.get().syncUrl);
            fresh.onLoad(early);
            expect(early).not.toHaveBeenCalled();

            await fresh.load();
            expect(early).toHaveReturnedWith('https://sync.example.com/');

            const late = vi.fn();
            fresh.onLoad(late);
            expect(late).toHaveBeenCalledTimes(1);
            expect(early).toHaveBeenCalledTimes(1);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
