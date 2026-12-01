import { describe, expect, test } from 'vitest';

import { pushToast, toastTimeout } from './toast-model.js';

describe('pushToast', () => {
    test('adds the toast after the ones on screen', () => {
        expect(pushToast(['a'], 'b', 3)).toEqual({ visible: ['a', 'b'], dropped: [] });
    });

    test('drops the oldest toasts beyond the maximum', () => {
        expect(pushToast(['a', 'b', 'c'], 'd', 3)).toEqual({ visible: ['b', 'c', 'd'], dropped: ['a'] });
        expect(pushToast(['a', 'b', 'c'], 'd', 2)).toEqual({ visible: ['c', 'd'], dropped: ['a', 'b'] });
    });

    test('always shows the new toast, even with a maximum below one', () => {
        expect(pushToast(['a'], 'b', 0)).toEqual({ visible: ['b'], dropped: ['a'] });
    });
});

describe('toastTimeout', () => {
    test('uses the default when the caller sets none', () => {
        expect(toastTimeout(undefined, 6000)).toBe(6000);
    });

    test("uses the caller's timeout", () => {
        expect(toastTimeout(1500, 6000)).toBe(1500);
    });

    test('keeps the toast until dismissed for 0, a negative or an infinite timeout', () => {
        expect(toastTimeout(0, 6000)).toBeUndefined();
        expect(toastTimeout(-1, 6000)).toBeUndefined();
        expect(toastTimeout(Number.POSITIVE_INFINITY, 6000)).toBeUndefined();
    });
});
