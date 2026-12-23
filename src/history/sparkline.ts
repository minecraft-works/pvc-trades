/**
 * Sparkline
 *
 * Geometry of the price history chart: a step line of the median (a point
 * holds until the next one), broken where the pair had no median, and an
 * optional reference line (this trade's price), on the same scale: an offer
 * below or above every median is drawn below or above them. Pure functions;
 * the SVG is rendered by price-history-view.ts.
 *
 * @module history/sparkline
 */

import type { HistoryPoint } from './price-trend.js';

/** Options for {@link buildSparkline} */
export interface SparklineOptions {
    readonly width: number;
    readonly height: number;
    /** Window start (unix seconds), the left edge */
    readonly from: number;
    /** Window end (unix seconds), the right edge */
    readonly to: number;
    /** A value drawn as a horizontal line, on the medians' scale (which stretches to it) */
    readonly reference?: number;
    /** Space kept above the highest and below the lowest value */
    readonly padding?: number;
}

/** Chart geometry */
export interface Sparkline {
    /** SVG path data (`M`/`H`/`V` only); empty without any median */
    readonly path: string;
    /** Y of the reference line, if one was asked for and there is a scale */
    readonly referenceY: number | undefined;
    /** Lowest median drawn */
    readonly low: number | undefined;
    /** Highest median drawn */
    readonly high: number | undefined;
}

interface Segment {
    readonly x0: number;
    readonly x1: number;
    readonly value: number | undefined;
}

const DEFAULT_PADDING = 4;

function round(value: number): number {
    return Math.round(value * 10) / 10;
}

/**
 * The horizontal pieces of the step line inside the window: a point holds
 * from its time until the next point's
 * @param points - Points sorted by time
 * @param from - Window start
 * @param to - Window end
 * @returns One segment per point that holds somewhere in the window, in unix seconds
 */
function segmentsIn(points: readonly HistoryPoint[], from: number, to: number): readonly Segment[] {
    const segments: Segment[] = [];
    for (const [index, point] of points.entries()) {
        const isLast = index === points.length - 1;
        const x0 = Math.max(point.ts, from);
        const x1 = Math.min(points[index + 1]?.ts ?? to, to);
        if (x1 > x0 || (isLast && x0 === x1)) {
            segments.push({ x0, x1, value: point.median });
        }
    }
    return segments;
}

/**
 * Build the step line of a price history
 * @param points - Points sorted by time
 * @param options - Size, window and reference value
 * @returns Path data, reference line position and the value range
 *
 * @example
 * buildSparkline([{ ts: 0, median: 10, ... }, { ts: 50, median: 20, ... }], { width: 100, height: 20, from: 0, to: 100, padding: 0 })
 * // { path: 'M0 20H50V0H100', referenceY: undefined, low: 10, high: 20 }
 */
export function buildSparkline(points: readonly HistoryPoint[], options: SparklineOptions): Sparkline {
    const { width, height, from, to, reference, padding = DEFAULT_PADDING } = options;
    const segments = segmentsIn(points, from, to);
    const values = segments.flatMap(segment => (segment.value === undefined ? [] : [segment.value]));
    if (values.length === 0) { return { path: '', referenceY: undefined, low: undefined, high: undefined }; }

    const low = Math.min(...values);
    const high = Math.max(...values);
    // The reference shares the scale: an offer outside the medians' range is drawn beyond them, never onto the lowest or highest
    const bottom = reference === undefined ? low : Math.min(low, reference);
    const top = reference === undefined ? high : Math.max(high, reference);
    const scaleX = (ts: number): number => round(to > from ? (ts - from) / (to - from) * width : width);
    const scaleY = (value: number): number => (top === bottom
        ? round(height / 2)
        : round(padding + (top - value) / (top - bottom) * (height - 2 * padding)));

    let path = '';
    let drawing = false;
    for (const segment of segments) {
        if (segment.value === undefined) {
            drawing = false;
            continue;
        }
        const y = scaleY(segment.value);
        path += drawing ? `V${String(y)}` : `M${String(scaleX(segment.x0))} ${String(y)}`;
        path += `H${String(scaleX(segment.x1))}`;
        drawing = true;
    }
    return { path, low, high, referenceY: reference === undefined ? undefined : scaleY(reference) };
}
