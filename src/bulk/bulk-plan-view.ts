/**
 * Templates of a bulk buy plan (ADR-041): one compact row per shop (its name
 * opens it on the map, its cost in the trade's own currencies), the
 * shortfall and what was left out. The texts come from bulk-summary.ts.
 * Loaded with the bulk buy dialog (bulk-dialog.ts).
 *
 * @module bulk/bulk-plan-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { icon } from '../rendering/icons.js';
import type { Trade } from '../types.js';
import type { BulkNeedPlan } from './bulk-plan.js';
import { describeShop, describeShortfall, describeSkipped, groupByShop, type ShopLines } from './bulk-summary.js';

/**
 * The shop's name and, under it, its owner (or its location without a name)
 * @param trade - The line's trade
 * @returns Name and second line
 */
function shopLabel(trade: Readonly<Trade>): { readonly name: string; readonly detail: string } {
    const location = `${trade.x}, ${trade.y}, ${trade.z}`;
    if (trade.shopName) { return { name: trade.shopName, detail: trade.shopOwner ?? location }; }
    return { name: trade.shopOwner ?? 'Shop', detail: location };
}

function shopTemplate(shop: ShopLines, need: BulkNeedPlan, openShop: (trade: Trade) => void): TemplateResult {
    const { trade, lines } = shop;
    const label = shopLabel(trade);
    const text = describeShop(shop, need);
    const where = `${label.name}: X ${trade.x}, Y ${trade.y}, Z ${trade.z}`;
    const purchases = lines.reduce((sum, line) => sum + line.purchases, 0);
    return html`
        <li class="dialog-row bulk-line" data-purchases=${purchases}>
            <button type="button" class="bulk-line-shop" title="Show ${where} on the map" @click=${() => { openShop(trade); }}>
                <span class="bulk-line-name">${label.name}</span>
                <span class="bulk-line-owner">${icon('pin')}${label.detail}</span>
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
    return html`
        ${shortfall ? html`<p class="bulk-shortfall" role="note">${shortfall}</p>` : nothing}
        ${need.lines.length > 0
            ? html`<ol class="dialog-rows bulk-lines" aria-label="Shops to buy from">${groupByShop(need.lines).map(shop => shopTemplate(shop, need, openShop))}</ol>`
            : html`<p class="bulk-empty">Nobody has ${name} for sale right now.</p>`}
        ${skipped ? html`<p class="dialog-hint bulk-skipped" title=${skipped.title}>${skipped.text}</p>` : nothing}
    `;
}
