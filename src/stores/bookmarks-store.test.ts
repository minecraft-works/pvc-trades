import { beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { BookmarksStore } from './bookmarks-store.js';

const mockLocalStorage = (() => {
    let data: Record<string, string> = {};
    return {
        getItem: (key: string) => data[key] ?? null,
        setItem: (key: string, value: string) => { data[key] = value; },
        removeItem: (key: string) => { delete data[key]; },
        clear: () => { data = {}; },
    };
})();

Object.defineProperty(globalThis, 'localStorage', { value: mockLocalStorage });

describe('BookmarksStore', () => {
    let store: BookmarksStore;

    beforeEach(() => {
        mockLocalStorage.clear();
        store = new BookmarksStore();
    });

    test('adds, updates, disables, removes, and restores bookmarks', () => {
        const listener = vi.fn();
        store.onChange(listener);

        const created = store.add({ x: 120.4, y: 64.6, z: -340.2, world: 'overworld', label: '  Iron farm  ' });
        expect(created.x).toBe(120);
        expect(created.y).toBe(65);
        expect(created.z).toBe(-340);
        expect(created.label).toBe('Iron farm');
        expect(created.color).toMatch(/^#[0-9a-f]{6}$/u);
        expect(store.getAll()).toHaveLength(1);
        expect(store.getEnabled()).toHaveLength(1);

        const updated = store.update(created.id, { label: 'Gold farm', y: 120, disabled: true });
        expect(updated?.label).toBe('Gold farm');
        expect(updated?.y).toBe(120);
        expect(updated?.disabled).toBe(true);
        expect(store.getEnabled()).toHaveLength(0);

        const removed = store.remove(created.id);
        expect(removed?.id).toBe(created.id);
        expect(store.getAll()).toHaveLength(0);

        if (removed) { store.restore(removed); }
        expect(store.getAll()).toHaveLength(1);
        expect(listener).toHaveBeenCalledTimes(4);
    });

    test('persists to localStorage and skips invalid entries on load', () => {
        const added = store.add({ x: 10, y: 70, z: 20, world: 'the_nether', color: '#38f2a8' });
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.BOOKMARKS) ?? '[]') as unknown[];
        localStorage.setItem(STORAGE_KEYS.BOOKMARKS, JSON.stringify([...raw, { id: 'bad', x: 1, y: 999, z: 1, world: 'overworld', color: '#ffffff', addedAt: 1 }]));

        const reloaded = new BookmarksStore();
        reloaded.load();
        expect(reloaded.getAll()).toEqual([added]);
    });

    test('replaceAll replaces the whole list in one notification', () => {
        store.add({ x: 1, y: 64, z: 1, world: 'overworld' });
        const listener = vi.fn();
        store.onChange(listener);

        store.replaceAll([
            { id: 'bm_a', x: 10, y: 64, z: 10, world: 'overworld', color: '#ff55aa', addedAt: 100 },
            { id: 'bm_b', x: 20, y: 70, z: 20, world: 'the_end', label: 'Enderman', color: '#38f2a8', addedAt: 200, disabled: true },
        ]);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(store.getAll().map(item => item.id)).toEqual(['bm_b', 'bm_a']);
        expect(store.getEnabled().map(item => item.id)).toEqual(['bm_a']);
    });

    test('links an Overworld and Nether bookmark and unlinks them back into two', () => {
        const ow = store.add({ x: 800, y: 64, z: -160, world: 'overworld', label: 'Base' });
        const nether = store.add({ x: 96, y: 128, z: -20, world: 'the_nether', label: 'Hub' });

        const merged = store.link(ow.id, nether.id);
        expect(merged?.id).toBe(ow.id);
        expect(merged?.label).toBe('Base / Hub');
        expect(merged?.color).toBe(ow.color);
        expect(merged?.linked).toEqual({ x: 96, y: 128, z: -20, world: 'the_nether' });
        expect(store.getAll()).toHaveLength(1);

        const split = store.unlink(ow.id);
        expect(split?.primary.linked).toBeUndefined();
        expect(split?.detached.world).toBe('the_nether');
        expect(split?.detached.x).toBe(96);
        expect(store.getAll()).toHaveLength(2);
    });
});
