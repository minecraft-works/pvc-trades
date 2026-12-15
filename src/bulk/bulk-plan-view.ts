/**
 * Templates of a bulk buy plan (ADR-041): one compact row per shop location
 * (its name opens it on the map, its owner muted under it, its cost), the
 * shortfall and what was left out. The texts come from bulk-summary.ts.
 * The row is shared with the sale plan (bulk-sell-view.ts). Loaded with the
 * bulk dialog (bulk-dialog.ts).
 *
 * @module bulk/bulk-plan-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { blockConversionsStore } from '../stores/block-conversions-store.js';
import type { Trade } from '../types.js';
import type { BulkNeedPlan } from './bulk-plan.js';
import { type BulkLineText, describeShop, describeShortfall, describeSkipped, groupByShop, nameShops, type ShopLines, type ShopName } from './bulk-summary.js';

/**
 * One shop's row of a plan, buying or selling: its name (opens it on the
 * map) with its owner muted, and on the right what it costs or pays
 * @param shop - The shop's plan lines
 * @param label - Its name and detail (`nameShops`)
 * @param text - The right side (`describeShop`, `describeSaleShop`)
 * @param openShop - Shows a shop on the map
 * @returns Template
 */
export function shopRowTemplate(shop: ShopLines<{ readonly trade: Trade; readonly purchases: number }>, label: ShopName, text: BulkLineText, openShop: (trade: Trade) => void): TemplateResult {
    const { trade, lines } = shop;
    const where = `${label.name}: X ${trade.x}, Y ${trade.y}, Z ${trade.z}`;
    const purchases = lines.reduce((sum, line) => sum + line.purchases, 0);
    return html`
        <li class="dialog-row bulk-line" data-purchases=${purchases}>
            <button type="button" class="dialog-row-main bulk-line-shop" title="Show ${where} on the map" @click=${() => { openShop(trade); }}>
                <span class="dialog-row-title bulk-line-name">${label.name}</span>
                ${label.detail ? html`<span class="dialog-row-meta bulk-line-owner">${label.detail}</span>` : nothing}
            </button>
            <span class="dialog-row-figures">
                <span class="dialog-row-figure bulk-line-total">${text.cost}</span>
                <span class="dialog-row-meta bulk-line-each">${text.each}${text.gets ? html`<span class="bulk-line-gets"> · ${text.gets}</span>` : nothing}</span>
            </span>
        </li>
    `;
}

/**
 * The plan of the dialog's one need: its shortfall, its shops and the offers left out
 * @param need - The need's plan
 * @param name - The item as the dialog names it
 * @param openShop - Shows a shop on the map
 * @returns Template
 */
export function needTemplate(need: BulkNeedPlan, name: string, openShop: (trade: Trade) => void): TemplateResult {
    const shortfall = describeShortfall(need);
    const skipped = describeSkipped(need);
    const shops = groupByShop(need.lines);
    const labels = nameShops(shops.map(shop => shop.trade));
    return html`
        ${shortfall ? html`<p class="bulk-shortfall" role="note">${shortfall}</p>` : nothing}
        ${need.lines.length > 0
            ? html`<ol class="dialog-rows bulk-lines" aria-label="Shops to buy from">${shops.map((shop, index) => shopRowTemplate(shop, labels[index] ?? { name: '', detail: undefined }, describeShop(shop, need, blockConversionsStore.get()), openShop))}</ol>`
            : html`<p class="bulk-empty">Nobody has ${name} for sale right now.</p>`}
        ${need.goodsOnly ? html`<p class="dialog-hint bulk-goods-only">Nobody sells it for currency: these shops take goods.</p>` : nothing}
        ${skipped ? html`<p class="dialog-hint bulk-skipped" title=${skipped.title}>${skipped.text}</p>` : nothing}
    `;
}
