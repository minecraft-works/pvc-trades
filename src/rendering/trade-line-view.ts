/**
 * A trade line drawn: what you give (regular), the arrow, and what you get
 * in a `<strong>`, the stronger side the eye lands on (trade-line.ts).
 *
 * @module rendering/trade-line-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { TRADE_ARROW, type TradeLine } from '../trade-line.js';

/**
 * Draw a trade line
 * @param line - Its give and get sides
 * @param extras - What follows the item got, such as its enchantment badge
 * @returns "give → get" spans
 */
export function tradeLineTemplate(line: TradeLine, extras: unknown = nothing): TemplateResult {
    return html`<span class="trade-give">${line.give}</span> <span class="trade-arrow">${TRADE_ARROW}</span> <strong class="trade-get">${line.get}</strong>${extras}`;
}
