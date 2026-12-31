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

import type { BlockConversions } from '../valuation/block-conversions.js';
import type { HistoryPoint } from './price-trend.js';

/** Display unit for chart prices when the trade pays in a block of the base currency */
export interface DisplayUnit {
    readonly name: string;
    /** Base currency units per one display unit (1 when unchanged, e.g. 9 for Diamond block) */
    readonly divisor: number;
}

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

/** A tick on the vertical price axis */
export interface YTick {
    readonly value: number;
    /** Y coordinate in SVG units */
    readonly y: number;
    /** Y position as a percentage of the plot height (0 = top, 100 = bottom) */
    readonly yPct: number;
}

/** A tick on the horizontal time axis */
export interface XTick {
    /** Unix seconds */
    readonly ts: number;
    /** X position as a percentage of the plot width (0 = left, 100 = right) */
    readonly xPct: number;
}

/** Vertical scale of a sparkline, shared by ticks and sampling */
export interface SparklineYScale {
    readonly low: number;
    readonly high: number;
    readonly height: number;
    readonly reference?: number | undefined;
    readonly padding?: number | undefined;
}

/** Options for {@link sampleSparkline} */
export interface SparklineSampleOptions extends SparklineYScale {
    /** Window start (unix seconds), the left edge */
    readonly from: number;
    /** Window end (unix seconds), the right edge */
    readonly to: number;
}

/** A point sampled along the horizontal time axis */
export interface SparklineSample {
    /** Sampled timestamp (unix seconds) */
    readonly ts: number;
    /** Median price holding at `ts`, or undefined in a gap or before the first point */
    readonly median: number | undefined;
    /** Cheapest price holding at `ts`, or undefined */
    readonly min: number | undefined;
    /** Horizontal position as a percentage of the plot width (0–100) */
    readonly xPct: number;
    /** Vertical position of the median as a percentage of the plot height (0–100), or undefined without a median */
    readonly yPct: number | undefined;
}

interface Segment {
    readonly x0: number;
    readonly x1: number;
    readonly value: number | undefined;
}

const DEFAULT_PADDING = 4;
const DEFAULT_Y_TICKS = 4;
const DEFAULT_X_TICKS = 4;
const FLOAT_EPSILON = 1e-9;

function round(value: number): number {
    return Math.round(value * 10) / 10;
}

function makeScaleY(scale: SparklineYScale): (value: number) => number {
    const { low, high, height, reference, padding = DEFAULT_PADDING } = scale;
    // The reference shares the scale: an offer outside the medians' range is drawn beyond them, never onto the lowest or highest
    const bottom = reference === undefined ? low : Math.min(low, reference);
    const top = reference === undefined ? high : Math.max(high, reference);
    return (value: number): number => (top === bottom
        ? round(height / 2)
        : round(padding + (top - value) / (top - bottom) * (height - 2 * padding)));
}

function niceStep(span: number, targetCount: number): number {
    const raw = span / Math.max(1, targetCount - 1);
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const normalized = raw / magnitude;
    if (normalized <= 1 + FLOAT_EPSILON) { return magnitude; }
    if (normalized <= 2 + FLOAT_EPSILON) { return 2 * magnitude; }
    if (normalized <= 2.5 + FLOAT_EPSILON) { return 2.5 * magnitude; }
    if (normalized <= 5 + FLOAT_EPSILON) { return 5 * magnitude; }
    return 10 * magnitude;
}

function ticksForStep(bottom: number, top: number, step: number): number[] {
    const first = Math.ceil(bottom / step - FLOAT_EPSILON);
    const last = Math.floor(top / step + FLOAT_EPSILON);
    const values: number[] = [];
    for (let index = first; index <= last; index++) {
        values.push(Number((index * step).toPrecision(12)));
    }
    return values;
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
    const scaleX = (ts: number): number => round(to > from ? (ts - from) / (to - from) * width : width);
    const scaleY = makeScaleY({ low, high, height, reference, padding });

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

/**
 * Clean, rounded Y-axis ticks inside the chart's vertical scale
 * @param scale - Vertical range and height of the chart
 * @param targetCount - Approximate number of ticks (default 4)
 * @returns Ticks ordered from lowest to highest value
 */
export function buildYAxisTicks(scale: SparklineYScale, targetCount = DEFAULT_Y_TICKS): readonly YTick[] {
    const bottom = scale.reference === undefined ? scale.low : Math.min(scale.low, scale.reference);
    const top = scale.reference === undefined ? scale.high : Math.max(scale.high, scale.reference);
    const scaleY = makeScaleY(scale);

    let values: number[];
    if (top === bottom) {
        values = [top];
    } else {
        const step = niceStep(top - bottom, targetCount);
        values = ticksForStep(bottom, top, step);
        if (values.length < 2) {
            values = ticksForStep(bottom, top, step / 2);
        }
        if (values.length < 2) {
            values = [bottom, top];
        }
    }

    return values.map((value) => {
        const y = scaleY(value);
        return { value, y, yPct: scale.height > 0 ? round(y / scale.height * 100) : 50 };
    });
}

/**
 * Evenly spaced X-axis ticks across the chart's time window
 * @param from - Window start (unix seconds)
 * @param to - Window end (unix seconds)
 * @param count - Number of ticks (default 4)
 * @returns Ticks ordered from left to right
 */
export function buildXAxisTicks(from: number, to: number, count = DEFAULT_X_TICKS): readonly XTick[] {
    if (to <= from || count <= 1) { return [{ ts: from, xPct: 0 }]; }
    const ticks: XTick[] = [];
    for (let index = 0; index < count; index++) {
        const fraction = index / (count - 1);
        ticks.push({
            ts: Math.round(from + fraction * (to - from)),
            xPct: round(fraction * 100),
        });
    }
    return ticks;
}

/**
 * Sample the step series at a horizontal fraction along the chart (0 = left, 1 = right)
 * @param points - Points sorted by time
 * @param options - Time window and vertical scale
 * @param fraction - Position across the plot, clamped to [0, 1]
 * @returns Timestamp, holding prices, and plot coordinates in percent
 */
export function sampleSparkline(
    points: readonly HistoryPoint[],
    options: SparklineSampleOptions,
    fraction: number,
): SparklineSample {
    const clamped = Math.min(1, Math.max(0, fraction));
    const ts = options.to > options.from
        ? Math.round(options.from + clamped * (options.to - options.from))
        : options.to;
    let holding: HistoryPoint | undefined;
    for (const point of points) {
        if (point.ts > ts) { break; }
        holding = point;
    }
    const scaleY = makeScaleY(options);
    const median = holding?.median;
    const yPct = median === undefined || options.height <= 0 ? undefined : round(scaleY(median) / options.height * 100);
    return { ts, median, yPct, min: holding?.min, xPct: round(clamped * 100) };
}

/**
 * Resolve the currency unit to display prices in: when a trade pays in a
 * reversible block (e.g. Diamond block) whose history is recorded in the base
 * currency (Diamond), display prices in that block unit instead.
 * @param costItemName - Valuation name of the trade's cost item
 * @param baseCostName - Base currency name of the history series
 * @param conversions - Block conversions
 * @returns Display unit name and divisor from base units
 */
export function resolveDisplayUnit(
    costItemName: string | undefined,
    baseCostName: string,
    conversions: Readonly<BlockConversions>,
): DisplayUnit {
    if (costItemName !== undefined) {
        const conversion = conversions[costItemName.toLowerCase()];
        if (conversion && conversion.reversible !== false && conversion.base.toLowerCase() === baseCostName.toLowerCase()) {
            return { name: costItemName, divisor: conversion.multiplier };
        }
    }
    return { name: baseCostName, divisor: 1 };
}

/**
 * Express a history series in a larger display unit by dividing every median
 * and minimum by the unit's divisor (e.g. 9 for Diamond → Diamond block).
 * @param points - Recorded points in base currency units
 * @param divisor - Base units per display unit
 * @returns Scaled points (or the input array when divisor is 1)
 */
export function scaleHistoryPoints(points: readonly HistoryPoint[], divisor: number): readonly HistoryPoint[] {
    if (divisor === 1) { return points; }
    return points.map(point => ({
        ...point,
        median: point.median === undefined ? undefined : point.median / divisor,
        min: point.min === undefined ? undefined : point.min / divisor,
    }));
}
