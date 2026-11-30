/**
 * Price History View
 *
 * The chart and trend in the trade details dialog (ADR-029), loaded on demand
 * with the dialog. Renders nothing (the slot stays hidden) when the history
 * Worker has no data for the pair or cannot be reached.
 *
 * @module history/price-history-view
 */

import { html, nothing, render, svg, type TemplateResult } from 'lit-html';

import { HISTORY } from '../constants.js';
import type { Trade } from '../types.js';
import { getPairPrice, type PairLot } from '../valuation/item-identity.js';
import { currencyDisplayName, formatAmount } from '../valuation/rate-presentation.js';
import { fetchHistory, type PriceHistory } from './history-client.js';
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

/** Chart size in SVG units; the template's viewBox repeats it */
const WIDTH = 240;
const HEIGHT = 56;
const ARROWS = { up: '▲', down: '▼', flat: '▶' } as const;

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
    const reference = chart.referenceY === undefined
        ? nothing
        : svg`<line class="sparkline-reference" x1="0" x2="${WIDTH}" y1="${chart.referenceY}" y2="${chart.referenceY}"></line>`;

    return html`
        <figure class="trade-detail-history-figure">
            <figcaption class="trade-detail-history-heading">${heading}${trendText.template}</figcaption>
            <svg class="trade-detail-sparkline" viewBox="0 0 240 56" role="img" aria-label="${label}">
                <title>${label}</title>
                ${reference}
                <path class="sparkline-median" d="${chart.path}"></path>
            </svg>
            <div class="trade-detail-history-range">Low ${formatAmount(chart.low)} · High ${formatAmount(chart.high)} · This offer ${formatAmount(pair.price)} (dashed) · Updated ${updated}</div>
        </figure>
    `;
}

/**
 * Fetch and show the price history of a trade's pair in a slot of the trade
 * details. The slot stays hidden when there is nothing to show, the Worker
 * fails, or the dialog moved on to another trade meanwhile.
 * @param slot - Hidden element to render into
 * @param options - Trade, Worker URL and evidence threshold
 */
export async function renderPriceHistory(slot: HTMLElement, options: PriceHistoryOptions): Promise<void> {
    const pair = getPairPrice(options.trade);
    if (!pair) { return; }
    const history = await fetchHistory({
        baseUrl: options.historyUrl,
        item: pair.resultName.toLowerCase(),
        currency: pair.costName.toLowerCase(),
        days: HISTORY.DEFAULT_DAYS,
    });
    const template = history ? historyTemplate(history, pair, options.minShops) : undefined;
    if (!template || !slot.isConnected) { return; }
    render(template, slot);
    slot.hidden = false;
}
