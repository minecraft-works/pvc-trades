/**
 * Templates of a bulk buy plan (ADR-041): the trades to make, what they
 * cost, the totals and what the plan could not do. Loaded with the bulk buy
 * dialog (bulk-dialog.ts).
 *
 * @module bulk/bulk-plan-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { currencyDisplayName, formatAmount, formatQuantity } from '../formatting.js';
import { getCostParts } from '../trade-cost.js';
import type { ItemComponent } from '../valuation/item-identity.js';
import { getBlockOf, presentAmount } from '../valuation/rate-presentation.js';
import type { BulkNeedPlan, BulkPlan, BulkPlanLine } from './bulk-plan.js';

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * An amount in base units, in the unit of the need's item (blocks for a need of blocks)
 * @param units - Base units
 * @param need - The need's plan
 * @returns e.g. "128 Golden carrot" or "10.1 Diamond block"
 */
function inNeedUnits(units: number, need: BulkNeedPlan): string {
    const amount = units / need.unitSize;
    const name = need.unitSize === 1 ? need.name : need.need.item;
    return `${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${name}`;
}

/**
 * Amounts per currency as they are paid: whole blocks, then the rest in the base item
 * @param parts - Amount per currency, in base units
 * @returns e.g. "56 Emerald block + 3 Emerald + 1 Diamond"
 */
function formatTotals(parts: readonly ItemComponent[]): string {
    return parts.flatMap((part) => {
        const name = currencyDisplayName(part.name);
        const block = getBlockOf(part.name);
        if (!block || part.amount < block.multiplier) { return [`${formatAmount(part.amount)} ${name}`]; }
        const blocks = Math.floor(part.amount / block.multiplier);
        const rest = part.amount - blocks * block.multiplier;
        const inBlocks = `${blocks.toLocaleString('en-US')} ${block.name}`;
        return rest > 0 ? [inBlocks, `${formatAmount(rest)} ${name}`] : [inBlocks];
    }).join(' + ');
}

/**
 * A value in the reference currency, in blocks when that reads better
 * @param value - Amount of the reference currency
 * @param reference - Reference currency
 * @param estimated - Whether a rate was estimated
 * @returns e.g. "≈ 350 Emerald"
 */
function formatReference(value: number, reference: string, estimated: boolean): string {
    const shown = presentAmount(value, reference);
    return `${estimated ? '≈ ' : ''}${formatAmount(shown.amount)} ${currencyDisplayName(shown.unit)}`;
}

/**
 * Whether a cost is simply an amount of the reference currency, so its value needs no second line
 * @param cost - Cost per currency
 * @param reference - Reference currency
 * @returns True for a cost in the reference currency only
 */
const isInReference = (cost: readonly ItemComponent[], reference: string): boolean =>
    cost.length === 1 && cost[0]?.name.toLowerCase() === reference.toLowerCase();

function lineTemplate(line: BulkPlanLine, need: BulkNeedPlan, reference: string): TemplateResult {
    const { trade, purchases } = line;
    const shop = trade.shopName ?? trade.shopOwner ?? 'Shop';
    const each = getCostParts(trade).map(part => formatQuantity(part.amount, part.name)).join(' + ');
    const subtotal = getCostParts(trade).map(part => formatQuantity(part.amount * purchases, part.name)).join(' + ');
    const showValue = line.estimated || !isInReference(line.costPerPurchase, reference);
    const value = line.valuePerPurchase * purchases;
    const valueTitle = line.estimated ? 'Estimated exchange rate' : 'At the exchange rate';
    return html`
        <li class="dialog-row bulk-line" data-purchases=${purchases}>
            <span class="bulk-line-purchases" title="Times to make the trade">×${purchases}</span>
            <span class="bulk-line-info">
                <strong>${formatQuantity(trade.resultAmount, trade.resultName)}</strong>
                <span class="bulk-line-shop">${shop} · ${trade.x} ${trade.y} ${trade.z}</span>
            </span>
            <span class="bulk-line-cost">
                <span class="bulk-line-subtotal">${subtotal}</span>
                <span class="bulk-line-each">${each} each · ${inNeedUnits(purchases * line.unitsPerPurchase, need)}</span>
                ${showValue ? html`<span class="bulk-line-value" title=${valueTitle}>${formatReference(value, reference, line.estimated)}</span>` : nothing}
            </span>
        </li>
    `;
}

function summaryTemplate(need: BulkNeedPlan): TemplateResult {
    if (need.lines.length === 0) {
        return html`<p class="bulk-summary bulk-shortfall">No shop has ${need.need.item} in stock right now.</p>`;
    }
    const shops = plural(need.lines.length, 'trade');
    if (need.shortfall > 0) {
        return html`<p class="bulk-summary bulk-shortfall">Only ${inNeedUnits(need.received, need)} in stock (${shops}): ${inNeedUnits(need.shortfall, need)} short.</p>`;
    }
    const extra = need.received - need.wanted;
    const overshoot = extra > 0 ? html` <span class="dialog-hint">(${inNeedUnits(extra, need)} extra: trades come in lots)</span>` : nothing;
    return html`<p class="bulk-summary">${inNeedUnits(need.received, need)} from ${shops}.${overshoot}</p>`;
}

function notesTemplate(need: BulkNeedPlan, reference: string): readonly TemplateResult[] {
    const notes: string[] = [];
    if (need.unpriced > 0) { notes.push(`${plural(need.unpriced, 'offer')} left out: no exchange rate into ${currencyDisplayName(reference)}.`); }
    if (need.chestFull > 0) { notes.push(`${plural(need.chestFull, 'offer')} left out: the shop's chest is full.`); }
    return notes.map(note => html`<p class="dialog-hint bulk-note">${note}</p>`);
}

function totalsTemplate(plan: BulkPlan): TemplateResult {
    const showReference = plan.estimated || !isInReference(plan.totals, plan.reference);
    return html`
        <section class="bulk-totals" aria-label="Total cost">
            <h3 class="dialog-section-title">Total cost</h3>
            <p class="bulk-total">${formatTotals(plan.totals)}</p>
            ${showReference ? html`<p class="bulk-total-reference">${formatReference(plan.referenceTotal, plan.reference, plan.estimated)}</p>` : nothing}
            ${plan.estimated ? html`<p class="dialog-hint">≈: some exchange rates are estimates.</p>` : nothing}
        </section>
    `;
}

/**
 * The plan: per need a summary, its trades and notes, then the totals
 * @param plan - The plan
 * @returns Template
 */
export function planTemplate(plan: BulkPlan): TemplateResult {
    return html`
        ${plan.needs.map(need => html`
            ${summaryTemplate(need)}
            ${need.lines.length > 0 ? html`<ol class="dialog-rows bulk-lines">${need.lines.map(line => lineTemplate(line, need, plan.reference))}</ol>` : nothing}
            ${notesTemplate(need, plan.reference)}
        `)}
        ${plan.totals.length > 0 ? totalsTemplate(plan) : nothing}
    `;
}
