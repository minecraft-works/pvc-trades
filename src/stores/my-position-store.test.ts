/**
 * Unit tests for the position of "me" (src/stores/my-position-store.ts)
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { MyPositionStore } from './my-position-store.js';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    },
});

const HERE = { x: 10, z: -20, world: 'overworld', at: 5 };

describe('MyPositionStore', () => {
    beforeEach(() => { storage.clear(); });

    test('shares the player name with live navigation', () => {
        storage.set(STORAGE_KEYS.NAV_PLAYER, ' Steve ');
        const store = new MyPositionStore();
        expect(store.playerName).toBe('Steve');
        store.setPlayerName('Alex');
        expect(storage.get(STORAGE_KEYS.NAV_PLAYER)).toBe('Alex');
    });

    test('remembers where the player was last seen, for that player only', () => {
        storage.set(STORAGE_KEYS.NAV_PLAYER, 'Steve');
        const store = new MyPositionStore();
        store.setOnline(HERE);
        expect(store.get()).toEqual({ name: 'Steve', status: 'online', live: HERE, last: HERE });
        store.setOffline();
        expect(store.get()).toEqual({ name: 'Steve', status: 'offline', live: undefined, last: HERE });
        expect(new MyPositionStore().get().last).toEqual(HERE);
        store.setPlayerName('Alex');
        expect(store.get()).toMatchObject({ name: 'Alex', status: 'locating', last: undefined });
    });

    test('an End position is neither the live position nor remembered', () => {
        storage.set(STORAGE_KEYS.NAV_PLAYER, 'Steve');
        const store = new MyPositionStore();
        store.setOnline(HERE);
        store.setOnline({ x: 100, z: 0, world: 'the_end', at: 6 });
        expect(store.get()).toEqual({ name: 'Steve', status: 'in-end', live: undefined, last: HERE });
        expect(JSON.parse(storage.get(STORAGE_KEYS.MY_LAST_POSITION) ?? '')).toMatchObject({ world: 'overworld' });
        // One saved by an older version is ignored
        storage.set(STORAGE_KEYS.MY_LAST_POSITION, JSON.stringify({ name: 'Steve', x: 1, z: 2, world: 'the_end', at: 1 }));
        expect(new MyPositionStore().get().last).toBeUndefined();
    });

    test('ignores a broken stored position', () => {
        storage.set(STORAGE_KEYS.NAV_PLAYER, 'Steve');
        storage.set(STORAGE_KEYS.MY_LAST_POSITION, '{');
        expect(new MyPositionStore().get().last).toBeUndefined();
        storage.set(STORAGE_KEYS.MY_LAST_POSITION, JSON.stringify({ name: 'Steve', x: 'far' }));
        expect(new MyPositionStore().get().last).toBeUndefined();
    });

    test('tells listeners about changes, not about repeats', () => {
        const store = new MyPositionStore();
        const listener = vi.fn();
        const stop = store.onChange(listener);
        store.setLocating();
        store.setLocating();
        store.setPlayerName('Steve');
        store.setPlayerName('Steve');
        expect(listener).toHaveBeenCalledTimes(2);
        stop();
        store.setIdle();
        expect(listener).toHaveBeenCalledTimes(2);
    });
});
