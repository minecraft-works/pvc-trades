import { describe, expect, test } from 'vitest';

import type { HistoryPoint } from './price-trend.js';
import { buildSparkline } from './sparkline.js';

function point(ts: number, median: number | undefined): HistoryPoint {
    return { ts, median, min: median, offers: 1, shops: 1 };
}

const BOX = { width: 100, height: 20, from: 0, to: 100, padding: 0 };

describe('buildSparkline', () => {
    test('draws a step line: each median holds until the next point', () => {
        const chart = buildSparkline([point(0, 10), point(50, 20)], BOX);

        expect(chart).toEqual({ path: 'M0 20H50V0H100', referenceY: undefined, low: 10, high: 20 });
    });

    test('starts at the window edge with the point that held before it, and ignores older ones', () => {
        const chart = buildSparkline([point(-200, 99), point(-50, 10), point(25, 20)], BOX);

        expect(chart.path).toBe('M0 20H25V0H100');
        expect(chart.high).toBe(20);
    });

    test('breaks the line where the pair had no median', () => {
        const chart = buildSparkline([point(0, 10), point(40, undefined), point(60, 20)], BOX);

        expect(chart.path).toBe('M0 20H40M60 0H100');
    });

    test('draws a flat line in the middle for one point or equal values', () => {
        expect(buildSparkline([point(30, 5)], BOX).path).toBe('M30 10H100');
        expect(buildSparkline([point(0, 5), point(50, 5)], BOX).path).toBe('M0 10H50V10H100');
    });

    test('keeps a padding, and draws the reference line on the medians\' scale, beyond them when it is outside their range', () => {
        const points = [point(0, 10), point(50, 20)];

        expect(buildSparkline(points, { ...BOX, padding: 2, reference: 15 }).referenceY).toBe(10);
        // An offer above every median: at the top, the medians below it
        const above = buildSparkline(points, { ...BOX, padding: 2, reference: 100 });
        expect(above.referenceY).toBe(2);
        expect(above.path).toBe('M0 18H50V16.2H100');
        // An offer below every median: under the lowest one, not on it
        const below = buildSparkline(points, { ...BOX, padding: 2, reference: 0 });
        expect(below.referenceY).toBe(18);
        expect(below.path).toBe('M0 10H50V2H100');
        expect(below).toMatchObject({ low: 10, high: 20 });
        expect(buildSparkline([point(0, 5)], { ...BOX, padding: 2, reference: 6 })).toMatchObject({ referenceY: 2, path: 'M0 18H100' });
        expect(buildSparkline([point(0, 5)], { ...BOX, padding: 2, reference: 4 })).toMatchObject({ referenceY: 18, path: 'M0 2H100' });
    });

    test('is empty without any median in the window', () => {
        expect(buildSparkline([], BOX)).toEqual({ path: '', referenceY: undefined, low: undefined, high: undefined });
        expect(buildSparkline([point(0, undefined)], { ...BOX, reference: 3 }).path).toBe('');
    });
});
