/**
 * Price History View
 *
 * The chart and trend in the trade details dialog (ADR-029), loaded on demand
 * with the dialog. Renders nothing (the slot stays hidden) when the history
 * Worker has no data for the pair or cannot be reached.
 *
 * @module history/price-history-view
 */

import { html, nothing, svg, type TemplateResult } from 'lit-html';

import { renderTemplate } from '../rendering/render.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import type { Trade } from '../types.js';
import { getPairPrice, getValuationName, type PairLot } from '../valuation/item-identity.js';
import { fetchHistory, type PriceHistory } from './history-client.js';
import { HISTORY, hourChange, type RowTrend, trendOf, valueAt } from './price-trend.js';
import {
    buildSparkline,
    buildXAxisTicks,
    buildYAxisTicks,
    type DisplayUnit,
    resolveDisplayUnit,
    sampleSparkline,
    scaleHistoryPoints,
    type Sparkline,
    type SparklineSample,
    type SparklineSampleOptions,
    type XTick,
    type YTick,
} from './sparkline.js';

/** Options for {@link renderPriceHistory} */
export interface PriceHistoryOptions {
    readonly trade: Readonly<Trade>;
    /** Base URL of the history Worker */
    readonly historyUrl: string;
    /** Independent shops the latest point needs for a trend */
    readonly minShops: number;
    /** The pair's change over the last hour as its trade row shows it, if it moved */
    readonly hourTrend?: RowTrend | undefined;
    /** Snapshot of the row trends: the history is fetched for it, and the row's change only shown beside the same snapshot */
    readonly snapshot?: number | undefined;
}

/** Chart size in SVG units; the template's viewBox and lines repeat it */
const WIDTH = 560;
const HEIGHT = 112;
const PADDING = 8;
/** Keyboard scrub step as a fraction of the window (~1 day of 30, or ~6 hours with Shift) */
const KEYBOARD_STEP = 1 / 30;
const KEYBOARD_FINE_STEP = 1 / 120;
const ARROWS = { up: '▲', down: '▼', flat: '▶' } as const;

/** A change as shown: its direction and whole percent */
interface Change {
    readonly direction: 'up' | 'down' | 'flat';
    readonly percent: number;
}

/** The changes below the heading: window in days and in words */
const CHANGE_WINDOWS = [[1, '24 hours'], [HISTORY.TREND_DAYS, `${String(HISTORY.TREND_DAYS)} days`]] as const;

// Small copies of the Rates tab's formatting (valuation/rate-presentation.ts): importing it
// would split that module out of the exchange rates chunk and add a preload map to the app.

/**
 * A price as shown: whole from 10 up, else two significant digits
 * @param value - Price, or undefined when unknown
 * @returns Formatted price, or a dash
 */
function formatAmount(value: number | undefined): string {
    if (value === undefined) { return '\u2014'; }
    return value.toLocaleString('en-US', value >= 10 ? { maximumFractionDigits: 0 } : { maximumSignificantDigits: 2 });
}

/**
 * An item or currency name as shown: first letter capitalised, without the enchantment signature
 * @param name - Valuation name, e.g. "diamond sword [sharpness 5]"
 * @returns Name as shown, e.g. "Diamond sword"
 */
function currencyDisplayName(name: string): string {
    const plain = name.split(' [', 1)[0] ?? name;
    return plain.charAt(0).toUpperCase() + plain.slice(1);
}

/**
 * A change in words, e.g. "▼ 12 % in 7 days"
 * @param change - Change, or undefined without enough history
 * @param period - Its window in words, e.g. "7 days"
 * @returns Visible text template and its plain-text equivalent (empty without a change)
 */
function describeChange(change: Change | undefined, period: string): { readonly template: TemplateResult | typeof nothing; readonly text: string } {
    if (!change) { return { template: nothing, text: '' }; }
    const { direction } = change;
    const flat = direction === 'flat';
    const amount = flat ? `steady over ${period}` : `${String(change.percent)} % in ${period}`;
    const spoken = flat ? nothing : html`<span class="visually-hidden">${direction}</span> `;
    return {
        template: html`<span class="trade-detail-history-trend trend-${direction}"><span aria-hidden="true">${ARROWS[direction]}</span> ${spoken}${amount}</span>`,
        text: flat ? amount : `${direction} ${amount}`,
    };
}

/**
 * The 24-hour and 7-day changes of the cheapest price, from the points like the chart
 * @param history - Recorded prices
 * @param minShops - Independent shops needed for a trend
 * @returns The changes there is enough history for
 */
function recentChanges(history: PriceHistory, minShops: number): ReturnType<typeof describeChange>[] {
    return CHANGE_WINDOWS.flatMap(([windowDays, period]) => {
        const trend = trendOf(history.points, { metric: 'min', now: history.to, minShops, windowDays });
        return trend ? [describeChange({ direction: trend.direction, percent: Math.round(Math.abs(trend.changePct)) }, period)] : [];
    });
}

/**
 * The line of recent changes under the heading
 * @param changes - From {@link recentChanges}
 * @returns The line, or nothing without changes
 */
function changesLine(changes: readonly ReturnType<typeof describeChange>[]): TemplateResult | typeof nothing {
    if (changes.length === 0) { return nothing; }
    const parts = changes.map((change, index) => (index === 0 ? change.template : html` · ${change.template}`));
    return html`<span class="trade-detail-history-changes">Cheapest price: ${parts}</span>`;
}

function formatTickDate(ts: number): string {
    return new Date(ts * 1000).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function formatDateTime(ts: number): string {
    return new Date(ts * 1000).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function formatSampleReadout(sample: SparklineSample, unit: string): string {
    const time = formatDateTime(sample.ts);
    if (sample.median === undefined) { return `${time} · No data`; }
    const cheapest = sample.min === undefined ? '' : ` · Cheapest ${formatAmount(sample.min)}`;
    return `${time} · Market ${formatAmount(sample.median)} ${unit}${cheapest}`;
}

/** Precomputed geometry and static text for one opened price history chart */
interface ChartModel {
    readonly chart: Sparkline;
    readonly yTicks: readonly YTick[];
    readonly xTicks: readonly XTick[];
    readonly scale: SparklineSampleOptions;
    readonly unit: string;
    readonly heading: string;
    readonly hourPart: TemplateResult | typeof nothing;
    readonly changes: readonly ReturnType<typeof describeChange>[];
    readonly label: string;
    readonly summary: string;
    readonly updated: string;
    readonly referenceY: number;
}

/** Interactive event handlers bound to the plot area */
interface ScrubHandlers {
    readonly onPointerDown: (event: PointerEvent) => void;
    readonly onPointerMove: (event: PointerEvent) => void;
    readonly onPointerLeave: (event: PointerEvent) => void;
    readonly onKeyDown: (event: KeyboardEvent) => void;
    readonly onBlur: () => void;
}

function buildChartModel(
    history: PriceHistory,
    pair: PairLot,
    displayUnit: DisplayUnit,
    options: PriceHistoryOptions,
): ChartModel | undefined {
    const displayPrice = pair.price / displayUnit.divisor;
    const chart = buildSparkline(history.points, { width: WIDTH, height: HEIGHT, from: history.from, to: history.to, reference: displayPrice, padding: PADDING });
    if (!chart.path || chart.low === undefined || chart.high === undefined) { return undefined; }
    const scale: SparklineSampleOptions = { from: history.from, to: history.to, low: chart.low, high: chart.high, height: HEIGHT, reference: displayPrice, padding: PADDING };
    const unit = currencyDisplayName(displayUnit.name);
    const latest = valueAt(history.points, history.to) ?? history.points.findLast(point => point.median !== undefined)?.median;
    const heading = `${String(HISTORY.DEFAULT_DAYS)}-day market price ${formatAmount(latest)} ${unit}`;
    const hourly = hourChange(history.points, { to: history.to, snapshot: options.snapshot, row: options.hourTrend, minShops: options.minShops });
    const hour = describeChange(hourly, '1 hour');
    const changes = recentChanges(history, options.minShops);
    const range = `low ${formatAmount(chart.low)}, high ${formatAmount(chart.high)}, this offer ${formatAmount(displayPrice)} ${unit} each`;
    const cheapestChanges = [hour, ...changes].filter(change => change.text !== '').map(change => change.text).join(', ');
    const label = [`Price history of ${currencyDisplayName(pair.resultName)} in ${unit}: ${heading}`, cheapestChanges && `cheapest price ${cheapestChanges}`, range].filter(Boolean).join('; ');
    return {
        chart,
        scale,
        unit,
        heading,
        changes,
        label,
        yTicks: buildYAxisTicks(scale),
        xTicks: buildXAxisTicks(history.from, history.to),
        hourPart: hourly ? html` · cheapest ${hour.template}` : nothing,
        summary: `Low ${formatAmount(chart.low)} · High ${formatAmount(chart.high)} · This offer ${formatAmount(displayPrice)} (dashed)`,
        updated: formatDateTime(history.to),
        referenceY: chart.referenceY ?? HEIGHT,
    };
}

function chartTemplate(model: ChartModel, sample: SparklineSample | undefined, handlers: ScrubHandlers): TemplateResult {
    const readout = sample ? formatSampleReadout(sample, model.unit) : model.summary;
    return html`
        <figure class="trade-detail-history-figure">
            <figcaption class="trade-detail-history-heading">
                ${model.heading}${model.hourPart}
                ${changesLine(model.changes)}
            </figcaption>
            <div class="trade-detail-chart">
                <div class="sparkline-y-axis" aria-hidden="true">
                    ${model.yTicks.map(tick => html`<span class="sparkline-y-tick" style="top: ${String(tick.yPct)}%">${formatAmount(tick.value)}</span>`)}
                </div>
                <div
                    class="sparkline-plot"
                    tabindex="0"
                    aria-label="Inspect price over time with Left and Right arrow keys"
                    @pointerdown=${handlers.onPointerDown}
                    @pointermove=${handlers.onPointerMove}
                    @pointerleave=${handlers.onPointerLeave}
                    @keydown=${handlers.onKeyDown}
                    @blur=${handlers.onBlur}
                >
                    <svg class="trade-detail-sparkline" viewBox="0 0 ${String(WIDTH)} ${String(HEIGHT)}" preserveAspectRatio="none" role="img" aria-label="${model.label}">
                        <title>${model.label}</title>
                        ${model.yTicks.map(tick => svg`<line class="sparkline-grid" x1="0" x2="${String(WIDTH)}" y1="${String(tick.y)}" y2="${String(tick.y)}"></line>`)}
                        <line class="sparkline-reference" x1="0" x2="${String(WIDTH)}" y1="${String(model.referenceY)}" y2="${String(model.referenceY)}"></line>
                        <path class="sparkline-median" d="${model.chart.path}"></path>
                    </svg>
                    ${sample ? html`<div class="sparkline-crosshair" style="left: ${String(sample.xPct)}%" aria-hidden="true"></div>` : nothing}
                    ${sample?.yPct === undefined ? nothing : html`<div class="sparkline-dot" style="left: ${String(sample.xPct)}%; top: ${String(sample.yPct)}%" aria-hidden="true"></div>`}
                </div>
                <div class="sparkline-x-axis" aria-hidden="true">
                    ${model.xTicks.map(tick => html`<span class="sparkline-x-tick" style="left: ${String(tick.xPct)}%">${formatTickDate(tick.ts)}</span>`)}
                </div>
            </div>
            <div class="trade-detail-history-range ${sample ? 'is-sampling' : ''}" aria-live="${sample ? 'polite' : 'off'}">${readout}</div>
            <div class="trade-detail-history-range">Updated ${model.updated}</div>
        </figure>
    `;
}

function pointerFraction(event: PointerEvent): number | undefined {
    if (!(event.currentTarget instanceof HTMLElement)) { return undefined; }
    const rect = event.currentTarget.getBoundingClientRect();
    return rect.width > 0 ? (event.clientX - rect.left) / rect.width : undefined;
}

function createScrubHandlers(
    getFraction: () => number | undefined,
    setFraction: (fraction: number | undefined) => void,
): ScrubHandlers {
    const sampleFromPointer = (event: PointerEvent): void => {
        const fraction = pointerFraction(event);
        if (fraction !== undefined) { setFraction(Math.min(1, Math.max(0, fraction))); }
    };
    return {
        onPointerDown(event: PointerEvent): void {
            if (event.pointerType !== 'mouse' && event.currentTarget instanceof HTMLElement) {
                try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer no longer active */ }
            }
            sampleFromPointer(event);
        },
        onPointerMove(event: PointerEvent): void {
            if (event.pointerType === 'mouse' || event.buttons > 0) { sampleFromPointer(event); }
        },
        onPointerLeave(event: PointerEvent): void {
            if (event.pointerType === 'mouse') { setFraction(undefined); }
        },
        onKeyDown(event: KeyboardEvent): void {
            const step = event.shiftKey ? KEYBOARD_FINE_STEP : KEYBOARD_STEP;
            const current = getFraction();
            if (event.key === 'ArrowLeft') {
                event.preventDefault();
                setFraction(Math.max(0, (current ?? 1) - step));
            } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                setFraction(Math.min(1, (current ?? 0) + step));
            } else if (event.key === 'Home') {
                event.preventDefault();
                setFraction(0);
            } else if (event.key === 'End') {
                event.preventDefault();
                setFraction(1);
            } else if (event.key === 'Escape' && current !== undefined) {
                event.preventDefault();
                event.stopPropagation();
                setFraction(undefined);
            }
        },
        onBlur(): void {
            if (getFraction() !== undefined) { setFraction(undefined); }
        },
    };
}

/**
 * Fetch and show the price history of a trade's pair in a slot of the trade
 * details. The slot collapses when there is nothing to show or the Worker
 * fails; nothing happens when the dialog moved on to another trade meanwhile.
 * @param slot - Busy element to render into
 * @param options - Trade, Worker URL and evidence threshold
 */
export async function renderPriceHistory(slot: HTMLElement, options: PriceHistoryOptions): Promise<void> {
    const conversions = blockConversionsStore.get();
    const pair = getPairPrice(options.trade, conversions);
    const history = pair && await fetchHistory({
        baseUrl: options.historyUrl,
        item: pair.resultName.toLowerCase(),
        currency: pair.costName.toLowerCase(),
        days: HISTORY.DEFAULT_DAYS,
        snapshot: options.snapshot,
    });
    const displayUnit = pair ? resolveDisplayUnit(getValuationName(options.trade.item1), pair.costName, conversions) : undefined;
    const scaledHistory = history && displayUnit
        ? { ...history, points: scaleHistoryPoints(history.points, displayUnit.divisor) }
        : undefined;
    const model = pair && scaledHistory && displayUnit ? buildChartModel(scaledHistory, pair, displayUnit, options) : undefined;
    if (!slot.isConnected) { return; }
    if (model && scaledHistory) {
        let fraction: number | undefined;
        const redraw = (): void => {
            if (!slot.isConnected) { return; }
            const sample = fraction === undefined ? undefined : sampleSparkline(scaledHistory.points, model.scale, fraction);
            renderTemplate(chartTemplate(model, sample, handlers), slot);
        };
        const handlers = createScrubHandlers(
            () => fraction,
            (next) => {
                if (next === fraction) { return; }
                fraction = next;
                redraw();
            },
        );
        redraw();
    } else {
        slot.hidden = true;
    }
    slot.removeAttribute('aria-busy');
}
