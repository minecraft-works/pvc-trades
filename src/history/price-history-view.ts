/**
 * Price History View
 *
 * The chart and trend in the trade details dialog (ADR-029), loaded on demand
 * with the dialog. Renders nothing (the slot stays hidden) when the history
 * Worker has no data for the pair or cannot be reached.
 *
 * @module history/price-history-view
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import type { Trade } from '../types.js';
import { getPairPrice, type PairLot } from '../valuation/item-identity.js';
import { fetchHistory, type PriceHistory } from './history-client.js';
import { HISTORY } from './history-constants.js';
import { type Trend, trendOf } from './price-trend.js';
import { buildSparkline } from './sparkline.js';

/** Options for {@link renderPriceHistory} */
export interface PriceHistoryOptions {
    readonly trade: Readonly<Trade>;
    /** Base URL of the history Worker */
    readonly historyUrl: string;
    /** Independent shops the latest point needs for a trend */
    readonly minShops: number;
}

/** Chart size in SVG units; the template's viewBox and line repeat it */
const WIDTH = 240;
const HEIGHT = 56;
const ARROWS = { up: '▲', down: '▼', flat: '▶' } as const;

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
 * Trend in words, e.g. "▼ 12 % in 7 days"
 * @param trend - Trend, or undefined without enough history
 * @returns Visible text template and its plain-text equivalent
 */
function describeTrend(trend: Trend | undefined): { readonly template: TemplateResult | typeof nothing; readonly text: string } {
    if (!trend) { return { template: nothing, text: '' }; }
    const { direction } = trend;
    const days = `${String(HISTORY.TREND_DAYS)} days`;
    const flat = direction === 'flat';
    const amount = flat ? `steady over ${days}` : `${String(Math.round(Math.abs(trend.changePct)))} % in ${days}`;
    const spoken = flat ? nothing : html`<span class="visually-hidden">${direction}</span> `;
    return {
        template: html` · <span class="trade-detail-history-trend trend-${direction}"><span aria-hidden="true">${ARROWS[direction]}</span> ${spoken}${amount}</span>`,
        text: flat ? amount : `${direction} ${amount}`,
    };
}

/**
 * The chart, header and range line for a pair with history
 * @param history - Recorded medians
 * @param pair - This trade's pair and price
 * @param minShops - Independent shops needed for a trend
 * @returns Template, or undefined when the window has no median to draw
 */
function historyTemplate(history: PriceHistory, pair: PairLot, minShops: number): TemplateResult | undefined {
    const chart = buildSparkline(history.points, { width: WIDTH, height: HEIGHT, from: history.from, to: history.to, reference: pair.price });
    if (!chart.path) { return undefined; }
    const trend = trendOf(history.points, { now: history.to, minShops });
    const unit = currencyDisplayName(pair.costName);
    const latest = trend?.latest ?? history.points.findLast(point => point.median !== undefined)?.median;
    const heading = `${String(HISTORY.DEFAULT_DAYS)}-day median ${formatAmount(latest)} ${unit}`;
    const trendText = describeTrend(trend);
    const range = `low ${formatAmount(chart.low)}, high ${formatAmount(chart.high)}, this offer ${formatAmount(pair.price)} ${unit} each`;
    const label = [`Price history of ${currencyDisplayName(pair.resultName)} in ${unit}: ${heading}`, trendText.text, range].filter(Boolean).join('; ');
    const updated = new Date(history.to * 1000).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    // Always defined here (a reference was given and there is a scale)
    const referenceY = chart.referenceY ?? HEIGHT;

    return html`
        <figure class="trade-detail-history-figure">
            <figcaption class="trade-detail-history-heading">${heading}${trendText.template}</figcaption>
            <svg class="trade-detail-sparkline" viewBox="0 0 240 56" role="img" aria-label="${label}">
                <title>${label}</title>
                <line class="sparkline-reference" x1="0" x2="240" y1="${referenceY}" y2="${referenceY}"></line>
                <path class="sparkline-median" d="${chart.path}"></path>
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
    const pair = getPairPrice(options.trade);
    const history = pair && await fetchHistory({
        baseUrl: options.historyUrl,
        item: pair.resultName.toLowerCase(),
        currency: pair.costName.toLowerCase(),
        days: HISTORY.DEFAULT_DAYS,
    });
    const template = pair && history ? historyTemplate(history, pair, options.minShops) : undefined;
    if (!slot.isConnected) { return; }
    if (template) {
        render(template, slot);
    } else {
        slot.hidden = true;
    }
    slot.removeAttribute('aria-busy');
}
