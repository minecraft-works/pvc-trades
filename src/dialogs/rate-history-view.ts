/**
 * Inline 30-day exchange rate history chart for a row in the Exchange Rates
 * dialog (ADR-069). Reuses the sparkline geometry (`src/history/sparkline.ts`)
 * and renders interactive Y/X ticks and pointer/keyboard scrubbing.
 *
 * @module dialogs/rate-history-view
 */

import { html, nothing, svg, type TemplateResult } from 'lit-html';

import { currencyDisplayName } from '../formatting.js';
import type { HistoryPoint } from '../history/price-trend.js';
import { fetchRateHistory, type RateHistory, toRateSparklinePoints } from '../history/rate-history-client.js';
import {
    buildSparkline, buildXAxisTicks, buildYAxisTicks, sampleSparkline,
    type Sparkline, type SparklineSample, type SparklineSampleOptions, type XTick, type YTick,
} from '../history/sparkline.js';
import { renderTemplate } from '../rendering/render.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { toBaseUnit } from '../valuation/item-identity.js';
import { formatEquivalent, formatRate, type RateQuestion } from '../valuation/rate-calculator.js';

const WIDTH = 360;
const HEIGHT = 80;
const PADDING = 6;
const DAYS = 30;
const KEY_STEP = 1 / 30;

/** Inputs needed to render one currency row's rate history */
export interface RateHistoryViewOptions {
    readonly historyUrl: string;
    readonly question: RateQuestion;
    /** Row's currency (may be a block, e.g. "Diamond block") */
    readonly target: string;
    /** Current value shown on the row (drawn as a reference line) */
    readonly currentValue: number | undefined;
    readonly blockConversions: Readonly<BlockConversions>;
}

interface RateChartModel {
    readonly chart: Sparkline;
    readonly points: readonly HistoryPoint[];
    readonly yTicks: readonly YTick[];
    readonly xTicks: readonly XTick[];
    readonly scale: SparklineSampleOptions;
    readonly heading: string;
    readonly summary: string;
    readonly targetName: string;
    readonly amount: number;
    readonly referenceY: number | undefined;
}

function formatTickDate(ts: number): string {
    return new Date(ts * 1000).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function formatDateTime(ts: number): string {
    return new Date(ts * 1000).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function formatValue(value: number | undefined, amount: number): string {
    return formatEquivalent(value, amount).text;
}

function formatReadout(sample: SparklineSample, targetName: string, amount: number): string {
    const time = formatDateTime(sample.ts);
    if (sample.median === undefined) { return `${time} · No data`; }
    return `${time} · ${formatValue(sample.median, amount)} ${targetName}`;
}

function buildModel(history: RateHistory, options: RateHistoryViewOptions, scaleFactor: number): RateChartModel | undefined {
    const points = toRateSparklinePoints(history.points, options.question.side, scaleFactor);
    const chart = buildSparkline(points, {
        width: WIDTH, height: HEIGHT, from: history.start, to: history.end,
        ...(options.currentValue !== undefined && { reference: options.currentValue }),
        padding: PADDING,
    });
    if (!chart.path || chart.low === undefined || chart.high === undefined) { return undefined; }
    const scale: SparklineSampleOptions = {
        low: chart.low, high: chart.high, height: HEIGHT, padding: PADDING,
        from: history.start, to: history.end, reference: options.currentValue,
    };
    const targetName = currencyDisplayName(options.target);
    const sideLabel = options.question.side === 'buy' ? 'Buying' : 'Selling';
    const amount = options.question.amount;
    const summary = `Low ${formatValue(chart.low, amount)} · High ${formatValue(chart.high, amount)} ${targetName}`;
    return {
        chart, points, scale, targetName, amount, summary,
        yTicks: buildYAxisTicks(scale),
        xTicks: buildXAxisTicks(history.start, history.end),
        heading: `${String(DAYS)}-day rate (${sideLabel}) · ${formatRate(amount)} ${currencyDisplayName(options.question.source)}`,
        referenceY: chart.referenceY,
    };
}

function chartTemplate(
    model: RateChartModel,
    sample: SparklineSample | undefined,
    handlers: {
        readonly onPointerDown: (event: PointerEvent) => void;
        readonly onPointerMove: (event: PointerEvent) => void;
        readonly onPointerLeave: (event: PointerEvent) => void;
        readonly onKeyDown: (event: KeyboardEvent) => void;
        readonly onBlur: () => void;
    }
): TemplateResult {
    return html`<div class="rate-history-head">
        <span class="rate-history-title">${model.heading}</span>
        <span class="rate-history-summary">${sample ? formatReadout(sample, model.targetName, model.amount) : model.summary}</span>
    </div>
    <div class="trade-detail-chart">
        <div class="sparkline-y-axis" aria-hidden="true">
            ${model.yTicks.map(tick => html`<span class="sparkline-y-tick" style="top: ${String(tick.yPct)}%">${formatValue(tick.value, model.amount)}</span>`)}
        </div>
        <div class="sparkline-plot" tabindex="0" role="img" aria-label="${model.heading}. ${model.summary}"
             @pointerdown=${handlers.onPointerDown} @pointermove=${handlers.onPointerMove}
             @pointerleave=${handlers.onPointerLeave} @keydown=${handlers.onKeyDown} @blur=${handlers.onBlur}>
            <svg class="trade-detail-sparkline" viewBox="0 0 ${String(WIDTH)} ${String(HEIGHT)}" preserveAspectRatio="none" aria-hidden="true">
                ${model.yTicks.map(tick => svg`<line class="sparkline-grid" x1="0" y1="${String(tick.y)}" x2="${String(WIDTH)}" y2="${String(tick.y)}"></line>`)}
                ${model.referenceY === undefined ? nothing : svg`<line class="sparkline-reference" x1="0" y1="${String(model.referenceY)}" x2="${String(WIDTH)}" y2="${String(model.referenceY)}"></line>`}
                <path class="sparkline-median" d="${model.chart.path}"></path>
            </svg>
            ${sample ? html`<div class="sparkline-crosshair" style="left: ${String(sample.xPct)}%" aria-hidden="true"></div>` : nothing}
            ${sample?.yPct === undefined ? nothing : html`<div class="sparkline-dot" style="left: ${String(sample.xPct)}%; top: ${String(sample.yPct)}%" aria-hidden="true"></div>`}
        </div>
        <div class="sparkline-x-axis" aria-hidden="true">
            ${model.xTicks.map(tick => html`<span class="sparkline-x-tick" style="left: ${String(tick.xPct)}%">${formatTickDate(tick.ts)}</span>`)}
        </div>
    </div>`;
}

function fractionOf(event: PointerEvent): number {
    const plot = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    const rect = plot?.getBoundingClientRect();
    return rect && rect.width > 0 ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) : 0;
}

/**
 * Fetch and render the 30-day exchange rate chart into `slot`.
 * @param slot - Container element inside the Exchange Rates row
 * @param options - History URL, active question, target currency, and block conversions
 */
export async function renderRateHistory(slot: HTMLElement, options: RateHistoryViewOptions): Promise<void> {
    const fromBase = toBaseUnit(options.question.source, 1, options.blockConversions);
    const toBase = toBaseUnit(options.target, 1, options.blockConversions);
    const scaleFactor = options.question.amount * fromBase.amount / toBase.amount;
    renderTemplate(html`<p class="rate-history-empty">Loading rate history…</p>`, slot);

    const history = await fetchRateHistory({
        baseUrl: options.historyUrl,
        from: fromBase.name.toLowerCase(),
        to: toBase.name.toLowerCase(),
        days: DAYS,
    });
    if (!slot.isConnected) { return; }
    // A failed load says so and offers Try again (ADR-067 §5); an answer without points is "no history yet"
    if (!history) {
        renderTemplate(html`<p class="rate-history-empty rate-history-failed">Couldn't load the rate history.
            <button type="button" class="dialog-button rate-history-retry" @click=${() => { void renderRateHistory(slot, options); }}>Try again</button></p>`, slot);
        return;
    }
    const model = buildModel(history, options, scaleFactor);
    if (!model) {
        renderTemplate(html`<p class="rate-history-empty">No 30-day rate history yet for this pair.</p>`, slot);
        return;
    }

    let fraction: number | undefined;
    const draw = (): void => {
        const sample = fraction === undefined ? undefined : sampleSparkline(model.points, model.scale, fraction);
        renderTemplate(chartTemplate(model, sample, {
            onPointerDown: (event) => {
                if (event.pointerType !== 'mouse' && event.currentTarget instanceof HTMLElement) {
                    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer no longer active */ }
                }
                fraction = fractionOf(event);
                draw();
            },
            onPointerMove: (event) => { if (event.pointerType === 'mouse' || event.buttons > 0) { fraction = fractionOf(event); draw(); } },
            onPointerLeave: (event) => { if (event.pointerType === 'mouse') { fraction = undefined; draw(); } },
            onBlur: () => { fraction = undefined; draw(); },
            onKeyDown: (event) => {
                if (event.key === 'Escape' && fraction !== undefined) {
                    event.preventDefault();
                    event.stopPropagation();
                    fraction = undefined;
                    draw();
                    return;
                }
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') { return; }
                event.preventDefault();
                const delta = event.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP;
                fraction = Math.min(1, Math.max(0, (fraction ?? 1) + delta));
                draw();
            },
        }), slot);
    };
    draw();
}
