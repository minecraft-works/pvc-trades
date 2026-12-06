/**
 * Bulk buy dialog (ADR-041): "I need N of X". Opened from a trade row's
 * menu ("Buy in bulk…"), loaded on demand (ADR-021) by app/bulk-buy.ts. The
 * title names the item as the table does; the amount is set with a stepper
 * in items, stacks or shulker boxes (bulk-amount-view.ts). The plan
 * (bulk-plan.ts) is redrawn on every change: one row per shop, and the
 * footer sums it up next to "Add to cart", which sets the cart quantities
 * so the Route tab can plan the trip. Offers in different currencies are
 * ranked in the one most of them use; each row and the total keep their own.
 *
 * @module bulk/bulk-dialog
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import { refreshCartButtonStates } from '../cart/index.js';
import { getMaxStackSize } from '../chest-space.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { isTradable } from '../library.js';
import { icon } from '../rendering/icons.js';
import { showToast } from '../rendering/toast.js';
import { cartStore } from '../stores/index.js';
import type { Item, Trade } from '../types.js';
import { toBaseUnit } from '../valuation/item-identity.js';
import { getBlockOf } from '../valuation/rate-presentation.js';
import { BASE_CURRENCY } from '../valuation/valuation-model.js';
import { type AmountInput, amountTemplate } from './bulk-amount-view.js';
import { type BulkItem, getAmountUnits, parseBulkAmount, toItemCount } from './bulk-item.js';
import { type BulkPlan, findItemTrades, planBulkPurchase } from './bulk-plan.js';
import { needTemplate } from './bulk-plan-view.js';
import { createCurrencyConverter, NO_RATES, rankReferenceCurrencies, type RateSource } from './bulk-rates.js';
import { type BulkItemTitle, describeAnnouncement, describeBulkItem, describePlanTotal, summarizeNeed } from './bulk-summary.js';

const DIALOG_ID = 'bulk-dialog';

/** Quiet time after the last change before the new total is announced */
const ANNOUNCE_DELAY_MS = 700;

/** What the dialog needs from the app */
export interface BulkDialogDeps {
    /** All current trades */
    readonly getTrades: () => readonly Trade[];
    /** Whether a trade is in a shop the player hid (ADR-042): plans never use it */
    readonly isHidden: (trade: Readonly<Trade>) => boolean;
    /** Exchange rates of the current shop data, undefined before the first load */
    readonly getRates: () => RateSource | undefined;
    /** What counts as money in a cost (`createCurrencyTest`): offers paid in goods are only used when nothing else sells the item */
    readonly isCurrency: (item: Readonly<Item>) => boolean;
    /** Open the cart on its Route tab */
    readonly showRoute: () => void;
    /** Show a shop on the map, over the dialog */
    readonly openShop: (trade: Trade) => void;
}

/** The dialog's opener */
export interface BulkDialog {
    /** Open the dialog for an item */
    readonly open: (item: BulkItem) => void;
}

interface State extends AmountInput {
    readonly item: BulkItem;
    /** What the live region last said */
    announcement: string;
}

/**
 * The dialog element, added to the page on first use
 * @returns The dialog
 */
function getDialogElement(): HTMLDialogElement {
    const existing = document.querySelector<HTMLDialogElement>(`#${DIALOG_ID}`);
    if (existing) { return existing; }
    const dialog = document.createElement('dialog');
    dialog.id = DIALOG_ID;
    dialog.className = 'app-dialog bulk-dialog';
    dialog.setAttribute('aria-labelledby', 'bulk-title');
    document.body.append(dialog);
    return dialog;
}

function closeDialog(): void {
    getDialogElement().close();
}

/**
 * What else counts as the item: its base, or the block it crafts into (ADR-019)
 * @param item - The item
 * @returns A hint, or undefined
 */
function equivalenceHint(item: BulkItem): string | undefined {
    // A named, enchanted or lore-bearing item is only ever itself
    if (item.stack !== undefined) { return undefined; }
    const base = toBaseUnit(item.name, 1);
    if (base.amount > 1) { return `${base.name} counts too: ${base.amount} make a ${item.name}.`; }
    const block = getBlockOf(item.name);
    return block ? `${block.name} counts too, as ${block.multiplier} ${item.name}.` : undefined;
}

const isSameItem = (a: BulkItem, b: BulkItem): boolean => a.name === b.name && a.stack === b.stack;

/** What the dialog shows besides its inputs */
interface View {
    readonly title: BulkItemTitle;
    /** Items needed */
    readonly amount: number;
    readonly plan: BulkPlan;
    /** The amount field takes the focus (a fine pointer: a phone would open its keyboard over the plan) */
    readonly focusAmount: boolean;
}

/** What the dialog's controls do */
interface Handlers {
    /** Plan again after an input changed */
    readonly changed: () => void;
    readonly addToCart: () => void;
    readonly openShop: (trade: Trade) => void;
}

function titleTemplate(title: BulkItemTitle): TemplateResult {
    return html`
        <h2 id="bulk-title" class="dialog-title bulk-title">
            <span class="visually-hidden">Buy in bulk: </span><span class="bulk-title-name">${title.name}</span>${title.enchantments
                ? html`<span class="bulk-enchants" title=${title.enchantmentsTitle ?? nothing}>${title.enchantments}</span>`
                : nothing}
        </h2>
    `;
}

function footerTemplate(view: View, addToCart: () => void): TemplateResult {
    const [need] = view.plan.needs;
    const summary = view.amount > 0 && need ? summarizeNeed(need, view.title.name) : undefined;
    const total = describePlanTotal(view.plan);
    const detail = total.detail ? html`<span class="bulk-total-detail" title=${total.title ?? 'All of it at the exchange rates'}>${total.detail}</span>` : nothing;
    return html`
        <div class="dialog-footer bulk-footer">
            <p class="bulk-summary">
                ${summary ? html`
                    <span class="bulk-count">${summary}</span>
                    <strong class="bulk-total" title=${total.title ?? nothing}>${total.total}</strong>
                    ${detail}
                ` : nothing}
            </p>
            <button type="button" class="dialog-button dialog-button--primary bulk-add" ?disabled=${!summary} @click=${addToCart}>${icon('cart')}<span>Add to cart</span></button>
        </div>
    `;
}

/**
 * The dialog's content: the item, the amount controls, the plan and the footer
 * @param current - The inputs, changed by the controls
 * @param view - The item's title and the plan
 * @param handlers - What the controls do
 * @returns Template
 */
function dialogTemplate(current: State, view: View, handlers: Handlers): TemplateResult {
    const hint = equivalenceHint(current.item);
    const [need] = view.plan.needs;
    return html`
        <header class="dialog-header">
            ${titleTemplate(view.title)}
            <button type="button" class="dialog-close" aria-label="Close" @click=${closeDialog}>${icon('close')}</button>
        </header>
        <div class="dialog-body bulk-body" tabindex="-1" ?autofocus=${!view.focusAmount}>
            ${hint ? html`<p class="dialog-hint bulk-hint">${hint}</p>` : nothing}
            ${amountTemplate(current, { units: getAmountUnits(current.item.type), autofocus: view.focusAmount, update: handlers.changed })}
            <section class="bulk-plan" aria-label="Plan">
                ${view.amount > 0 && need ? needTemplate(need, view.title.name, handlers.openShop) : html`<p class="bulk-empty">How many do you need?</p>`}
            </section>
        </div>
        ${footerTemplate(view, handlers.addToCart)}
        <p class="visually-hidden bulk-status" aria-live="polite">${current.announcement}</p>
    `;
}

/**
 * Set the cart quantity of every trade of a plan to its purchases (adding
 * the trades that are not in the cart yet), then say so
 * @param plan - The plan
 * @param showRoute - Opens the cart's Route tab, the toast's action
 */
function addPlanToCart(plan: BulkPlan, showRoute: () => void): void {
    const lines = plan.needs.flatMap(need => need.lines);
    if (lines.length === 0) { return; }
    for (const { trade, purchases } of lines) {
        if (!cartStore.has(trade)) { cartStore.add(trade); }
        cartStore.setQuantity(trade, purchases);
    }
    refreshCartButtonStates();
    closeDialog();
    const purchases = lines.reduce((sum, line) => sum + line.purchases, 0);
    showToast({
        message: `Added ${lines.length} ${lines.length === 1 ? 'trade' : 'trades'} to the cart (${purchases} ${purchases === 1 ? 'purchase' : 'purchases'})`,
        action: { label: 'Show route', run: showRoute },
    });
}

/**
 * Create the dialog; its element is added to the page on first opening
 * @param deps - Trades, exchange rates, the route and the map
 * @returns The opener
 */
export function createBulkDialog(deps: BulkDialogDeps): BulkDialog {
    let state: State | undefined;
    let plan: BulkPlan | undefined;
    let announceTimer: ReturnType<typeof setTimeout> | undefined;
    /** The item's trades, found once per item and set of trades */
    let itemTrades: { readonly all: readonly Trade[]; readonly item: BulkItem; readonly trades: readonly Trade[] } | undefined;

    function getItemTrades(item: BulkItem): readonly Trade[] {
        const all = deps.getTrades();
        if (itemTrades?.all !== all || !isSameItem(itemTrades.item, item)) {
            itemTrades = { all, item, trades: findItemTrades(all, { item: item.name, stack: item.stack }) };
        }
        return itemTrades.trades;
    }

    const handlers: Handlers = {
        changed: () => {
            update();
            clearTimeout(announceTimer);
            announceTimer = setTimeout(announce, ANNOUNCE_DELAY_MS);
        },
        addToCart: () => { if (plan) { addPlanToCart(plan, deps.showRoute); } },
        openShop: deps.openShop,
    };

    function computePlan(current: State): { readonly view: View; readonly plan: BulkPlan } {
        const rates = deps.getRates() ?? NO_RATES;
        const trades = getItemTrades(current.item);
        // Offers in different currencies are ranked in the one most of them are paid in
        const [reference = BASE_CURRENCY] = rankReferenceCurrencies(trades.filter(trade => isTradable(trade) && !deps.isHidden(trade)), rates);
        const amount = toItemCount(parseBulkAmount(current.amount), current.unit, current.item.type);
        const planned = planBulkPurchase([{ amount, item: current.item.name, stack: current.item.stack }], trades, createCurrencyConverter(rates, reference), { isHidden: deps.isHidden, isCurrency: deps.isCurrency });
        const focusAmount = globalThis.matchMedia('(pointer: fine)').matches;
        return { plan: planned, view: { amount, focusAmount, plan: planned, title: describeBulkItem(current.item, trades) } };
    }

    function update(): void {
        if (!state) { return; }
        const result = computePlan(state);
        plan = result.plan;
        render(dialogTemplate(state, result.view, handlers), getDialogElement());
    }

    function announce(): void {
        if (!state || !plan || !getDialogElement().open) { return; }
        state.announcement = parseBulkAmount(state.amount) > 0 ? describeAnnouncement(plan, describeBulkItem(state.item, getItemTrades(state.item)).name) : '';
        update();
    }

    function open(item: BulkItem): void {
        const sameItem = state !== undefined && isSameItem(state.item, item);
        state = sameItem && state ? state : { item, amount: '1', unit: getMaxStackSize(item.type) > 1 ? 'stacks' : 'items', announcement: '' };
        state.announcement = '';
        clearTimeout(announceTimer);
        const dialog = getDialogElement();
        openDialog(dialog, update);
        if (document.activeElement instanceof HTMLInputElement && document.activeElement.id === 'bulk-amount') { document.activeElement.select(); }
    }

    return { open };
}
