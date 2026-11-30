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

    test('keeps a padding and clamps the reference line into the chart', () => {
        const points = [point(0, 10), point(50, 20)];

        expect(buildSparkline(points, { ...BOX, padding: 2, reference: 15 }).referenceY).toBe(10);
        expect(buildSparkline(points, { ...BOX, padding: 2, reference: 100 }).referenceY).toBe(2);
        expect(buildSparkline(points, { ...BOX, padding: 2, reference: 0 }).referenceY).toBe(18);
        expect(buildSparkline([point(0, 5)], { ...BOX, padding: 2, reference: 6 }).referenceY).toBe(2);
        expect(buildSparkline([point(0, 5)], { ...BOX, padding: 2, reference: 4 }).referenceY).toBe(18);
    });

    test('is empty without any median in the window', () => {
        expect(buildSparkline([], BOX)).toEqual({ path: '', referenceY: undefined, low: undefined, high: undefined });
        expect(buildSparkline([point(0, undefined)], { ...BOX, reference: 3 }).path).toBe('');
    });
});
