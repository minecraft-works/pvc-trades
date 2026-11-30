import { describe, expect, test } from 'vitest';

import { type HistoryPoint, trendOf, valueAt } from './price-trend.js';

const DAY = 86_400;
const NOW = 1_800_000_000;

function point(ts: number, median: number | undefined, shops = 3): HistoryPoint {
    return { ts, median, shops, min: median, offers: median === undefined ? 0 : 4 };
}

describe('valueAt', () => {
    const points = [point(100, 10), point(200, undefined), point(300, 12)];

    test('returns the median that holds at a time', () => {
        expect(valueAt(points, 99)).toBeUndefined();
        expect(valueAt(points, 100)).toBe(10);
        expect(valueAt(points, 150)).toBe(10);
        expect(valueAt(points, 250)).toBeUndefined();
        expect(valueAt(points, 9999)).toBe(12);
    });
});

describe('trendOf', () => {
    test('compares the median now with the one at the start of the window', () => {
        const trend = trendOf([point(NOW - 10 * DAY, 15), point(NOW - 3 * DAY, 16), point(NOW - DAY, 13.2)], { now: NOW });

        expect(trend).toMatchObject({ direction: 'down', latest: 13.2, low: 13.2, high: 16 });
        expect(trend?.changePct).toBeCloseTo(-12, 5);
    });

    test('reads small changes as flat and larger rises as up', () => {
        expect(trendOf([point(NOW - 8 * DAY, 100), point(NOW - DAY, 102)], { now: NOW })?.direction).toBe('flat');
        expect(trendOf([point(NOW - 8 * DAY, 100), point(NOW - DAY, 110)], { now: NOW })?.direction).toBe('up');
    });

    test('defaults to the time of the last point and a 7-day window', () => {
        expect(trendOf([point(0, 10), point(7 * DAY, 20)])?.changePct).toBe(100);
        expect(trendOf([point(0, 10), point(6 * DAY, 20)])).toBeUndefined();
    });

    test('has no trend without two medians, a median at both ends, or enough shops now', () => {
        expect(trendOf([point(NOW - 8 * DAY, 10)], { now: NOW })).toBeUndefined();
        expect(trendOf([point(NOW - 8 * DAY, 10), point(NOW - DAY, undefined)], { now: NOW })).toBeUndefined();
        expect(trendOf([point(NOW - 6 * DAY, 10), point(NOW - DAY, 12)], { now: NOW })).toBeUndefined();
        expect(trendOf([point(NOW - 8 * DAY, 10), point(NOW - DAY, 12, 1)], { now: NOW, minShops: 2 })).toBeUndefined();
    });
});
