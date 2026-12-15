import { beforeEach, describe, expect, test } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { isFlipAlertOn, setFlipAlertOn } from './flip-alert-store.js';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    },
});

describe('flip alert switch', () => {
    beforeEach(() => { storage.clear(); });

    test('is off until turned on, and stays as set', () => {
        expect(isFlipAlertOn()).toBe(false);
        setFlipAlertOn(true);
        expect(isFlipAlertOn()).toBe(true);
        expect(storage.get(STORAGE_KEYS.FLIP_ALERTS)).toBe('on');
        setFlipAlertOn(false);
        expect(isFlipAlertOn()).toBe(false);
        expect(storage.has(STORAGE_KEYS.FLIP_ALERTS)).toBe(false);
    });

    test('ignores any other saved value', () => {
        storage.set(STORAGE_KEYS.FLIP_ALERTS, 'yes');
        expect(isFlipAlertOn()).toBe(false);
    });
});
