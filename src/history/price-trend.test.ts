import { describe, expect, test } from 'vitest';

import { type HistoryPoint, hourChange, trendOf, valueAt } from './price-trend.js';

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
    test('follows the cheapest price when asked: a dear shop closing moves the median, not the cheapest offer', () => {
        const closing = [
            { ...point(NOW - 8 * DAY, 10), min: 5 },
            { ...point(NOW - DAY, 8), min: 5 },
        ];
        expect(trendOf(closing, { now: NOW })?.direction).toBe('down');
        expect(trendOf(closing, { now: NOW, metric: 'min' })?.direction).toBe('flat');

        const cheaper = [{ ...point(NOW - 8 * DAY, 10), min: 6 }, { ...point(NOW - DAY, 10), min: 4 }];
        expect(trendOf(cheaper, { now: NOW, metric: 'min' })).toMatchObject({ direction: 'down', latest: 4, low: 4, high: 6 });
    });
});

describe('hourChange', () => {
    const HOUR = 3600;
    const row = { direction: 'down', percent: 12 } as const;
    // Fell 10 % at NOW, after holding since a day before
    const points = [point(NOW - DAY, 20), point(NOW, 18)];

    test('beside a history of the row\'s snapshot, shows the row\'s change, or none when the row has none', () => {
        expect(hourChange(points, { row, to: NOW, snapshot: NOW, minShops: 2 })).toBe(row);
        expect(hourChange(points, { to: NOW, snapshot: NOW, row: undefined, minShops: 2 })).toBeUndefined();
    });

    test('beside a newer history, reads the change from its points instead of showing an older snapshot\'s', () => {
        expect(hourChange(points, { row, to: NOW, snapshot: NOW - HOUR, minShops: 2 })).toEqual({ direction: 'down', percent: 10 });
        expect(hourChange(points, { row, to: NOW, snapshot: NOW - 2 * HOUR, minShops: 2 })).toEqual({ direction: 'down', percent: 10 });
        expect(hourChange([point(NOW - DAY, 20), point(NOW, 19.9)], { row, to: NOW, snapshot: NOW - HOUR, minShops: 2 })).toBeUndefined();
    });

    test('shows none without row trends, after a gap, or beside an older history', () => {
        expect(hourChange(points, { row, to: NOW, snapshot: undefined, minShops: 2 })).toBeUndefined();
        expect(hourChange(points, { row, to: NOW, snapshot: NOW - 3 * HOUR, minShops: 2 })).toBeUndefined();
        expect(hourChange(points, { row, to: NOW - HOUR, snapshot: NOW, minShops: 2 })).toBeUndefined();
    });
});
