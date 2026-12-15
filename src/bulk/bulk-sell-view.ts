/**
 * Templates of a bulk sale plan (ADR-041): one compact row per shop that
 * buys (its name opens it on the map, its owner muted under it, what it
 * pays), what no buyer takes and the buyers left out, in the purchase
 * plan's row style (bulk-plan-view.ts). The texts come from
 * bulk-sell-summary.ts. Loaded with the bulk dialog (bulk-dialog.ts).
 *
 * @module bulk/bulk-sell-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { blockConversionsStore } from '../stores/block-conversions-store.js';
import type { Trade } from '../types.js';
import { shopRowTemplate } from './bulk-plan-view.js';
import type { BulkSalePlan } from './bulk-sell.js';
import { describeLeftover, describeNoSale, describeSaleShop, describeSaleSkipped } from './bulk-sell-summary.js';
import { groupByShop, nameShops } from './bulk-summary.js';

/**
 * The sale plan: what no buyer takes, the shops that buy and the buyers left out
 * @param plan - The sale plan
 * @param name - The item as the dialog names it
 * @param openShop - Shows a shop on the map
 * @returns Template
 */
export function saleTemplate(plan: BulkSalePlan, name: string, openShop: (trade: Trade) => void): TemplateResult {
    const leftover = describeLeftover(plan);
    const skipped = describeSaleSkipped(plan);
    const shops = groupByShop(plan.lines);
    const labels = nameShops(shops.map(shop => shop.trade));
    return html`
        ${leftover ? html`<p class="bulk-shortfall" role="note">${leftover}</p>` : nothing}
        ${plan.lines.length > 0
            ? html`<ol class="dialog-rows bulk-lines" aria-label="Shops to sell to">${shops.map((shop, index) => shopRowTemplate(shop, labels[index] ?? { name: '', detail: undefined }, describeSaleShop(shop, plan, blockConversionsStore.get()), openShop))}</ol>`
            : html`<p class="bulk-empty">${describeNoSale(plan, name)}</p>`}
        ${plan.goodsOnly ? html`<p class="dialog-hint bulk-goods-only">Nobody pays currency for it: these shops pay in goods.</p>` : nothing}
        ${skipped ? html`<p class="dialog-hint bulk-skipped" title=${skipped.title}>${skipped.text}</p>` : nothing}
    `;
}
