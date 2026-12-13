import { beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import type { getRoutePlan, onRoutePlanChange, rememberRoutePlan, setRoutePlan } from './route-plan-store.js';

/** The store's functions */
interface RoutePlanStore {
    readonly getRoutePlan: typeof getRoutePlan;
    readonly onRoutePlanChange: typeof onRoutePlanChange;
    readonly rememberRoutePlan: typeof rememberRoutePlan;
    readonly setRoutePlan: typeof setRoutePlan;
}

const storage = new Map<string, string>();
let storageFull = false;
vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
        if (storageFull) { throw new Error('QuotaExceededError'); }
        storage.set(key, value);
    },
});

/**
 * A fresh copy of the store, as on a page load
 * @returns The store's functions
 */
async function loadStore(): Promise<RoutePlanStore> {
    vi.resetModules();
    return import('./route-plan-store.js');
}

describe('route plan', () => {
    beforeEach(() => {
        storage.clear();
        storageFull = false;
    });

    test('is dynamic until the player chooses static', async () => {
        const { getRoutePlan } = await loadStore();
        expect(getRoutePlan()).toEqual({ mode: 'dynamic', order: [] });
    });

    test('comes back from storage on the next page load', async () => {
        storage.set(STORAGE_KEYS.ROUTE_PLAN, JSON.stringify({ mode: 'static', order: ['b', 'a'] }));
        const { getRoutePlan } = await loadStore();
        expect(getRoutePlan()).toEqual({ mode: 'static', order: ['b', 'a'] });
    });

    test.each([
        ['not JSON', '{mode'],
        ['an unknown mode', JSON.stringify({ mode: 'fastest', order: [] })],
        ['an order that is not trade keys', JSON.stringify({ mode: 'static', order: [1, 2] })],
    ])('is dynamic when storage holds %s', async (_case, stored) => {
        storage.set(STORAGE_KEYS.ROUTE_PLAN, stored);
        const { getRoutePlan } = await loadStore();
        expect(getRoutePlan()).toEqual({ mode: 'dynamic', order: [] });
    });

    test('a chosen plan is kept and every listener hears of it', async () => {
        const { getRoutePlan, onRoutePlanChange, setRoutePlan } = await loadStore();
        const first = vi.fn();
        const second = vi.fn();
        onRoutePlanChange(first);
        onRoutePlanChange(second);

        setRoutePlan({ mode: 'static', order: ['a', 'b'] });

        expect(getRoutePlan()).toEqual({ mode: 'static', order: ['a', 'b'] });
        expect(JSON.parse(storage.get(STORAGE_KEYS.ROUTE_PLAN) ?? 'null')).toEqual({ mode: 'static', order: ['a', 'b'] });
        expect(first).toHaveBeenCalledExactlyOnceWith({ mode: 'static', order: ['a', 'b'] });
        expect(second).toHaveBeenCalledExactlyOnceWith({ mode: 'static', order: ['a', 'b'] });
    });

    test('the same plan again (as sync echoes it back) tells nobody', async () => {
        const { onRoutePlanChange, setRoutePlan } = await loadStore();
        setRoutePlan({ mode: 'static', order: ['a', 'b'] });
        const listener = vi.fn();
        onRoutePlanChange(listener);

        setRoutePlan({ mode: 'static', order: ['a', 'b'] });
        expect(listener).not.toHaveBeenCalled();

        setRoutePlan({ mode: 'static', order: ['b', 'a'] });
        expect(listener).toHaveBeenCalledExactlyOnceWith({ mode: 'static', order: ['b', 'a'] });
    });

    test('a dynamic route keeps no order', async () => {
        const { getRoutePlan, onRoutePlanChange, setRoutePlan } = await loadStore();
        const listener = vi.fn();
        onRoutePlanChange(listener);

        setRoutePlan({ mode: 'dynamic', order: ['a'] });
        expect(listener).not.toHaveBeenCalled();

        setRoutePlan({ mode: 'static', order: ['a'] });
        setRoutePlan({ mode: 'dynamic', order: ['a'] });
        expect(getRoutePlan()).toEqual({ mode: 'dynamic', order: [] });
        expect(listener).toHaveBeenLastCalledWith({ mode: 'dynamic', order: [] });
    });

    test('remembering a plan (the cart changed a static order) keeps it without telling anyone', async () => {
        const { getRoutePlan, onRoutePlanChange, rememberRoutePlan } = await loadStore();
        const listener = vi.fn();
        onRoutePlanChange(listener);

        rememberRoutePlan({ mode: 'static', order: ['c'] });

        expect(getRoutePlan()).toEqual({ mode: 'static', order: ['c'] });
        expect(JSON.parse(storage.get(STORAGE_KEYS.ROUTE_PLAN) ?? 'null')).toEqual({ mode: 'static', order: ['c'] });
        expect(listener).not.toHaveBeenCalled();
    });

    test('holds for this visit when storage refuses it', async () => {
        storageFull = true;
        const { getRoutePlan, setRoutePlan } = await loadStore();

        setRoutePlan({ mode: 'static', order: ['a'] });

        expect(getRoutePlan()).toEqual({ mode: 'static', order: ['a'] });
        expect(storage.has(STORAGE_KEYS.ROUTE_PLAN)).toBe(false);
    });
});
