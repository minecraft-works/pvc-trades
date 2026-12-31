import { describe, expect, test } from 'vitest';

import type { HistoryPoint } from './price-trend.js';
import {
    buildSparkline,
    buildXAxisTicks,
    buildYAxisTicks,
    resolveDisplayUnit,
    sampleSparkline,
    scaleHistoryPoints,
} from './sparkline.js';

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

describe('buildYAxisTicks', () => {
    test('picks rounded ticks inside the range and maps them to SVG y and percent', () => {
        const ticks = buildYAxisTicks({ low: 10, high: 20, height: 100, padding: 0 });

        expect(ticks).toEqual([
            { value: 10, y: 100, yPct: 100 },
            { value: 15, y: 50, yPct: 50 },
            { value: 20, y: 0, yPct: 0 },
        ]);
    });

    test('includes the reference value in the vertical range and halves the step when fewer than two nice ticks fit', () => {
        const ticks = buildYAxisTicks({ low: 234, high: 297, reference: 144, height: 100, padding: 0 });

        expect(ticks.map(tick => tick.value)).toEqual([150, 200, 250]);
    });

    test('returns a single centered tick when the scale is flat', () => {
        expect(buildYAxisTicks({ low: 42, high: 42, height: 100, padding: 10 })).toEqual([
            { value: 42, y: 50, yPct: 50 },
        ]);
    });

    test('handles fractional prices cleanly without floating-point noise', () => {
        const ticks = buildYAxisTicks({ low: 0.2, high: 0.8, height: 100, padding: 0 });

        expect(ticks.map(tick => tick.value)).toEqual([0.2, 0.4, 0.6, 0.8]);
    });
});

describe('buildXAxisTicks', () => {
    test('returns evenly spaced timestamps and percentages across the window', () => {
        expect(buildXAxisTicks(1000, 4000, 4)).toEqual([
            { ts: 1000, xPct: 0 },
            { ts: 2000, xPct: 33.3 },
            { ts: 3000, xPct: 66.7 },
            { ts: 4000, xPct: 100 },
        ]);
    });

    test('returns a single tick when the window has zero length', () => {
        expect(buildXAxisTicks(1000, 1000, 4)).toEqual([{ ts: 1000, xPct: 0 }]);
    });
});

describe('sampleSparkline', () => {
    const scale = { from: 0, to: 100, low: 10, high: 20, height: 100, padding: 0 };

    test('returns the holding step value and coordinates at a fraction', () => {
        const points: HistoryPoint[] = [
            { ts: 0, median: 10, min: 8, offers: 3, shops: 2 },
            { ts: 50, median: 20, min: 18, offers: 4, shops: 3 },
        ];

        expect(sampleSparkline(points, scale, 0.25)).toEqual({
            ts: 25,
            median: 10,
            min: 8,
            xPct: 25,
            yPct: 100,
        });
        expect(sampleSparkline(points, scale, 0.75)).toEqual({
            ts: 75,
            median: 20,
            min: 18,
            xPct: 75,
            yPct: 0,
        });
    });

    test('clamps fractions outside [0, 1] and reports undefined in gaps or before the first point', () => {
        const points = [point(20, 10), point(50, undefined), point(80, 20)];

        expect(sampleSparkline(points, scale, -0.5)).toEqual({ ts: 0, median: undefined, min: undefined, xPct: 0, yPct: undefined });
        expect(sampleSparkline(points, scale, 0.6)).toEqual({ ts: 60, median: undefined, min: undefined, xPct: 60, yPct: undefined });
        expect(sampleSparkline(points, scale, 1.5)).toEqual({ ts: 100, median: 20, min: 20, xPct: 100, yPct: 0 });
    });
});

describe('resolveDisplayUnit', () => {
    const conversions = {
        'diamond block': { base: 'diamond', multiplier: 9 },
        'quartz block': { base: 'quartz', multiplier: 4, reversible: false },
    };

    test('uses the trade cost block when it converts reversibly to the history base currency', () => {
        expect(resolveDisplayUnit('Diamond block', 'Diamond', conversions)).toEqual({
            name: 'Diamond block',
            divisor: 9,
        });
    });

    test('keeps the base currency when the cost item is already base, non-reversible, or another item', () => {
        expect(resolveDisplayUnit('Diamond', 'Diamond', conversions)).toEqual({ name: 'Diamond', divisor: 1 });
        expect(resolveDisplayUnit('Quartz block', 'Quartz', conversions)).toEqual({ name: 'Quartz', divisor: 1 });
        expect(resolveDisplayUnit('Diamond block', 'Emerald', conversions)).toEqual({ name: 'Emerald', divisor: 1 });
        expect(resolveDisplayUnit(undefined, 'Diamond', conversions)).toEqual({ name: 'Diamond', divisor: 1 });
    });
});

describe('scaleHistoryPoints', () => {
    test('divides medians and minimums by the divisor and preserves gaps', () => {
        const points: HistoryPoint[] = [
            { ts: 0, median: 252, min: 234, offers: 5, shops: 3 },
            { ts: 3600, median: undefined, min: undefined, offers: 0, shops: 0 },
        ];

        expect(scaleHistoryPoints(points, 9)).toEqual([
            { ts: 0, median: 28, min: 26, offers: 5, shops: 3 },
            { ts: 3600, median: undefined, min: undefined, offers: 0, shops: 0 },
        ]);
        expect(scaleHistoryPoints(points, 1)).toBe(points);
    });
});
