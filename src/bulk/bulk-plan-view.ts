/**
 * Templates of a bulk buy plan (ADR-041): one compact row per shop location
 * (its name opens it on the map, its owner muted under it, its cost), the
 * shortfall and what was left out. The texts come from bulk-summary.ts.
 * Loaded with the bulk buy dialog (bulk-dialog.ts).
 *
 * @module bulk/bulk-plan-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { Trade } from '../types.js';
import type { BulkNeedPlan } from './bulk-plan.js';
import { describeShop, describeShortfall, describeSkipped, groupByShop, nameShops, type ShopLines, type ShopName } from './bulk-summary.js';

function shopTemplate(shop: ShopLines, label: ShopName, need: BulkNeedPlan, openShop: (trade: Trade) => void): TemplateResult {
    const { trade, lines } = shop;
    const text = describeShop(shop, need);
    const where = `${label.name}: X ${trade.x}, Y ${trade.y}, Z ${trade.z}`;
    const purchases = lines.reduce((sum, line) => sum + line.purchases, 0);
    return html`
        <li class="dialog-row bulk-line" data-purchases=${purchases}>
            <button type="button" class="bulk-line-shop" title="Show ${where} on the map" @click=${() => { openShop(trade); }}>
                <span class="bulk-line-name">${label.name}</span>
                ${label.detail ? html`<span class="bulk-line-owner">${label.detail}</span>` : nothing}
            </button>
            <span class="bulk-line-cost">
                <span class="bulk-line-total">${text.cost}</span>
                <span class="bulk-line-each">${text.each}${text.gets ? html`<span class="bulk-line-gets"> · ${text.gets}</span>` : nothing}</span>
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
            ? html`<ol class="dialog-rows bulk-lines" aria-label="Shops to buy from">${shops.map((shop, index) => shopTemplate(shop, labels[index] ?? { name: '', detail: undefined }, need, openShop))}</ol>`
            : html`<p class="bulk-empty">Nobody has ${name} for sale right now.</p>`}
        ${need.goodsOnly ? html`<p class="dialog-hint bulk-goods-only">Nobody sells it for currency: these shops take goods.</p>` : nothing}
        ${skipped ? html`<p class="dialog-hint bulk-skipped" title=${skipped.title}>${skipped.text}</p>` : nothing}
    `;
}
