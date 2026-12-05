import { describe, expect, test } from 'vitest';

import { alignToDevicePixels, getVisibleRange, snapToDevicePixels } from './virtual-list.js';

const base = { viewportHeight: 640, rowHeight: 32, count: 1000, overscan: 10 };

describe('getVisibleRange', () => {
    test('list below the viewport top renders from the first row', () => {
        expect(getVisibleRange({ ...base, offset: -200 })).toEqual({ start: 0, end: 24 });
    });

    test('scrolled into the list renders the visible rows plus overscan', () => {
        expect(getVisibleRange({ ...base, offset: 3200 })).toEqual({ start: 90, end: 130 });
    });

    test('stops at the end of the list', () => {
        expect(getVisibleRange({ ...base, offset: 31_900 })).toEqual({ start: 986, end: 1000 });
    });

    test('scrolled past a list that shrank renders nothing', () => {
        expect(getVisibleRange({ ...base, count: 5, offset: 3200 })).toEqual({ start: 5, end: 5 });
    });
});

describe('snapToDevicePixels', () => {
    test('rounds up to a whole number of device pixels', () => {
        expect(snapToDevicePixels(32, 1.1) * 1.1).toBeCloseTo(36, 9);
        expect(snapToDevicePixels(32, 1)).toBe(32);
        expect(snapToDevicePixels(32, 1.25)).toBe(32);
    });

    test('leaves an unusable height or scale alone', () => {
        expect(snapToDevicePixels(32, 0)).toBe(32);
        expect(snapToDevicePixels(0, 2)).toBe(0);
    });
});

describe('alignToDevicePixels', () => {
    test('moves an edge between two device pixels down onto the next one', () => {
        expect((181.5 / 1.1 + alignToDevicePixels(181.5 / 1.1, 1.1)) * 1.1).toBeCloseTo(182, 9);
    });

    test('leaves an edge that is on a device pixel', () => {
        expect(alignToDevicePixels(100, 1)).toBe(0);
        expect(alignToDevicePixels(40 / 1.25, 1.25)).toBe(0);
    });
});
