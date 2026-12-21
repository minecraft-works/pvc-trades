import { describe, expect, test, vi } from 'vitest';

import { DEFAULT_MAP_LAYERS } from '../map/map-layers.js';
import type { MAP_LAYERS_KEY, mapLayersStore } from './map-layers-store.js';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    },
});

/**
 * A fresh store, as a page that just loaded has it
 * @returns The store module
 */
async function freshStore(): Promise<{ readonly mapLayersStore: typeof mapLayersStore; readonly MAP_LAYERS_KEY: typeof MAP_LAYERS_KEY }> {
    vi.resetModules();
    return import('./map-layers-store.js');
}

describe('map layers store', () => {
    test('starts with players and shops, keeps what is set, and tells the listeners', async () => {
        storage.clear();
        const { mapLayersStore, MAP_LAYERS_KEY } = await freshStore();
        expect(mapLayersStore.get()).toEqual(DEFAULT_MAP_LAYERS);
        let told = 0;
        mapLayersStore.onChange(() => { told++; });
        mapLayersStore.set({ ...DEFAULT_MAP_LAYERS, players: false });
        expect(told).toBe(1);
        expect(JSON.parse(storage.get(MAP_LAYERS_KEY) ?? '{}')).toMatchObject({ players: false });
        const reloaded = await freshStore();
        expect(reloaded.mapLayersStore.get().players).toBe(false);
    });

    test('reads a broken copy as the defaults', async () => {
        storage.clear();
        const { mapLayersStore, MAP_LAYERS_KEY } = await freshStore();
        storage.set(MAP_LAYERS_KEY, '{not json');
        expect(mapLayersStore.get()).toEqual(DEFAULT_MAP_LAYERS);
    });
});
