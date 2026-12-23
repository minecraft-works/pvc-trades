/**
 * Price History View
 *
 * The chart and trend in the trade details dialog (ADR-029), loaded on demand
 * with the dialog. Renders nothing (the slot stays hidden) when the history
 * Worker has no data for the pair or cannot be reached.
 *
 * @module history/price-history-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { renderTemplate } from '../rendering/render.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import type { Trade } from '../types.js';
import { getPairPrice, type PairLot } from '../valuation/item-identity.js';
import { fetchHistory, type PriceHistory } from './history-client.js';
import { HISTORY, hourChange, type RowTrend, trendOf, valueAt } from './price-trend.js';
import { buildSparkline } from './sparkline.js';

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

/** Chart size in SVG units; the template's viewBox and line repeat it */
const WIDTH = 240;
const HEIGHT = 56;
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

/**
 * The chart, header and range line for a pair with history
 * @param history - Recorded medians
 * @param pair - This trade's pair and price
 * @param options - Evidence threshold, and the row's hourly trend and its snapshot
 * @returns Template, or undefined when the window has no median to draw
 */
function historyTemplate(history: PriceHistory, pair: PairLot, options: PriceHistoryOptions): TemplateResult | undefined {
    const chart = buildSparkline(history.points, { width: WIDTH, height: HEIGHT, from: history.from, to: history.to, reference: pair.price });
    if (!chart.path) { return undefined; }
    const unit = currencyDisplayName(pair.costName);
    const latest = valueAt(history.points, history.to) ?? history.points.findLast(point => point.median !== undefined)?.median;
    const heading = `${String(HISTORY.DEFAULT_DAYS)}-day median ${formatAmount(latest)} ${unit}`;
    const hourly = hourChange(history.points, { to: history.to, snapshot: options.snapshot, row: options.hourTrend, minShops: options.minShops });
    const hour = describeChange(hourly, '1 hour');
    const hourPart = hourly ? html` · cheapest ${hour.template}` : nothing;
    const changes = recentChanges(history, options.minShops);
    const range = `low ${formatAmount(chart.low)}, high ${formatAmount(chart.high)}, this offer ${formatAmount(pair.price)} ${unit} each`;
    const cheapestChanges = [hour, ...changes].filter(change => change.text !== '').map(change => change.text).join(', ');
    const label = [`Price history of ${currencyDisplayName(pair.resultName)} in ${unit}: ${heading}`, cheapestChanges && `cheapest price ${cheapestChanges}`, range].filter(Boolean).join('; ');
    const updated = new Date(history.to * 1000).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    // Always defined here (a reference was given and there is a scale)
    const referenceY = chart.referenceY ?? HEIGHT;

    return html`
        <figure class="trade-detail-history-figure">
            <figcaption class="trade-detail-history-heading">
                ${heading}${hourPart}
                ${changesLine(changes)}
            </figcaption>
            <svg class="trade-detail-sparkline" viewBox="0 0 240 56" role="img" aria-label="${label}">
                <title>${label}</title>
                <path class="sparkline-median" d="${chart.path}"></path>
                <line class="sparkline-reference" x1="0" x2="240" y1="${referenceY}" y2="${referenceY}"></line>
            </svg>
            <div class="trade-detail-history-range">Low ${formatAmount(chart.low)} · High ${formatAmount(chart.high)} · This offer ${formatAmount(pair.price)} (dashed)</div>
            <div class="trade-detail-history-range">Updated ${updated}</div>
        </figure>
    `;
}

/**
 * Fetch and show the price history of a trade's pair in a slot of the trade
 * details. The slot collapses when there is nothing to show or the Worker
 * fails; nothing happens when the dialog moved on to another trade meanwhile.
 * @param slot - Busy element to render into
 * @param options - Trade, Worker URL and evidence threshold
 */
export async function renderPriceHistory(slot: HTMLElement, options: PriceHistoryOptions): Promise<void> {
    const pair = getPairPrice(options.trade, blockConversionsStore.get());
    const history = pair && await fetchHistory({
        baseUrl: options.historyUrl,
        item: pair.resultName.toLowerCase(),
        currency: pair.costName.toLowerCase(),
        days: HISTORY.DEFAULT_DAYS,
        snapshot: options.snapshot,
    });
    const template = pair && history ? historyTemplate(history, pair, options) : undefined;
    if (!slot.isConnected) { return; }
    if (template) {
        renderTemplate(template, slot);
    } else {
        slot.hidden = true;
    }
    slot.removeAttribute('aria-busy');
}
