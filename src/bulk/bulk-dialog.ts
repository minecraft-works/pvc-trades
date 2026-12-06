/**
 * Bulk buy dialog (ADR-041): "I need N of X". Opened from a trade row's
 * menu ("Buy in bulk…"), loaded on demand (ADR-021) by app/bulk-buy.ts. The
 * amount is typed in items, stacks or shulker boxes; the plan
 * (bulk-plan.ts) is redrawn on every change, and "Add all to cart" sets the
 * cart quantities so the Route tab can plan the trip.
 *
 * @module bulk/bulk-dialog
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import { refreshCartButtonStates } from '../cart/index.js';
import { getMaxStackSize } from '../chest-space.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { currencyDisplayName } from '../formatting.js';
import { isTradable } from '../library.js';
import { icon } from '../rendering/icons.js';
import { showToast } from '../rendering/toast.js';
import { cartStore } from '../stores/index.js';
import type { Trade } from '../types.js';
import { toBaseUnit } from '../valuation/item-identity.js';
import { getBlockOf } from '../valuation/rate-presentation.js';
import { BASE_CURRENCY } from '../valuation/valuation-model.js';
import { type AmountUnit, type BulkItem, SHULKER_BOX_SLOTS, toItemCount } from './bulk-item.js';
import { type BulkPlan, findItemTrades, planBulkPurchase } from './bulk-plan.js';
import { planTemplate } from './bulk-plan-view.js';
import { createCurrencyConverter, rankReferenceCurrencies,type RateSource } from './bulk-rates.js';

const DIALOG_ID = 'bulk-dialog';

/** What the dialog needs from the app */
export interface BulkDialogDeps {
    /** All current trades */
    readonly getTrades: () => readonly Trade[];
    /** Whether a trade is in a shop the player hid (ADR-042): plans never use it */
    readonly isHidden: (trade: Readonly<Trade>) => boolean;
    /** Exchange rates of the current shop data, undefined before the first load */
    readonly getRates: () => RateSource | undefined;
    /** Open the cart on its Route tab */
    readonly showRoute: () => void;
}

/** The dialog's opener */
export interface BulkDialog {
    /** Open the dialog for an item */
    readonly open: (item: BulkItem) => void;
}

/** No rate at all */
function noRate(): undefined {
    // Nothing to quote before the first data load
}

/** Rates when there are none yet: only costs in the reference currency itself can be compared */
const NO_RATES: RateSource = {
    currencies: { currencies: [], quote: noRate },
    tightRates: new Map(),
    getValue: noRate,
};

interface State {
    readonly item: BulkItem;
    /** The amount as typed */
    amount: string;
    unit: AmountUnit;
    reference: string | undefined;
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
 * The units the amount can be typed in, with their size in items
 * @param type - Item type
 * @returns Unit and label
 */
function unitOptions(type: string): readonly { readonly unit: AmountUnit; readonly label: string }[] {
    const stack = getMaxStackSize(type);
    const items = { unit: 'items', label: 'items' } as const;
    const shulkers = { unit: 'shulkers', label: `shulker boxes (${stack * SHULKER_BOX_SLOTS})` } as const;
    return stack > 1 ? [items, { unit: 'stacks', label: `stacks (${stack})` }, shulkers] : [items, shulkers];
}

/**
 * What else counts as the item: its base, or the block it crafts into (ADR-019)
 * @param item - The item
 * @returns A hint, or undefined
 */
function equivalenceHint(item: BulkItem): string | undefined {
    const base = toBaseUnit(item.name, 1);
    if (base.amount > 1) { return `${base.name} counts too: ${base.amount} make a ${item.name}.`; }
    const block = getBlockOf(item.name);
    return block ? `${block.name} counts too, as ${block.multiplier} ${item.name}.` : undefined;
}

/** What the dialog shows besides its inputs */
interface View {
    /** Currencies to compare in, the default first */
    readonly references: readonly string[];
    readonly reference: string;
    /** Items needed */
    readonly amount: number;
    readonly plan: BulkPlan;
}

/** What the dialog's controls do */
interface Handlers {
    /** Plan again after an input changed */
    readonly update: () => void;
    readonly addAllToCart: () => void;
}

/**
 * The dialog's content: the item, amount, unit and currency, the plan and the cart button
 * @param current - The inputs, changed by the controls
 * @param view - Currencies and the plan
 * @param handlers - What the controls do
 * @returns Template
 */
function dialogTemplate(current: State, view: View, handlers: Handlers): TemplateResult {
    const units = unitOptions(current.item.type);
    const onAmount = (event: Event): void => {
        if (event.currentTarget instanceof HTMLInputElement) { current.amount = event.currentTarget.value; }
        handlers.update();
    };
    const onUnit = (event: Event): void => {
        const chosen = event.currentTarget instanceof HTMLSelectElement ? event.currentTarget.value : undefined;
        current.unit = units.find(option => option.unit === chosen)?.unit ?? current.unit;
        handlers.update();
    };
    const onReference = (event: Event): void => {
        if (event.currentTarget instanceof HTMLSelectElement) { current.reference = event.currentTarget.value; }
        handlers.update();
    };
    const hint = equivalenceHint(current.item);
    const hasLines = view.plan.needs.some(need => need.lines.length > 0);
    return html`
        <header class="dialog-header">
            <h2 id="bulk-title" class="dialog-title">Buy in bulk</h2>
            <button type="button" class="dialog-close" aria-label="Close" @click=${closeDialog}>${icon('close')}</button>
        </header>
        <div class="dialog-body bulk-body" tabindex="-1">
            <p class="bulk-item"><strong>${current.item.name}</strong></p>
            ${hint ? html`<p class="dialog-hint">${hint}</p>` : nothing}
            <div class="bulk-inputs">
                <label class="bulk-field">Amount
                    <input id="bulk-amount" class="dialog-input bulk-amount" type="number" inputmode="numeric" min="1" step="1" autofocus
                        .value=${current.amount} @input=${onAmount}>
                </label>
                <select id="bulk-unit" class="dialog-input bulk-unit" aria-label="Unit" @change=${onUnit}>
                    ${units.map(option => html`<option value=${option.unit} ?selected=${option.unit === current.unit}>${option.label}</option>`)}
                </select>
                <label class="bulk-field">Compare in
                    <select id="bulk-currency" class="dialog-input bulk-currency" @change=${onReference}>
                        ${view.references.map(name => html`<option value=${name} ?selected=${name === view.reference}>${currencyDisplayName(name)}</option>`)}
                    </select>
                </label>
            </div>
            <section class="bulk-plan" aria-live="polite" aria-label="Plan">
                ${view.amount > 0 ? planTemplate(view.plan) : html`<p class="dialog-hint">Enter how many you need.</p>`}
            </section>
        </div>
        <div class="dialog-footer">
            <button type="button" class="dialog-button dialog-button--primary bulk-add" ?disabled=${!hasLines} @click=${handlers.addAllToCart}>Add all to cart</button>
        </div>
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
 * @param deps - Trades, exchange rates and the route
 * @returns The opener
 */
export function createBulkDialog(deps: BulkDialogDeps): BulkDialog {
    let state: State | undefined;
    let plan: BulkPlan | undefined;
    /** The item's trades, found once per item and set of trades */
    let itemTrades: { readonly all: readonly Trade[]; readonly item: string; readonly trades: readonly Trade[] } | undefined;

    function getItemTrades(item: BulkItem): readonly Trade[] {
        const all = deps.getTrades();
        if (itemTrades?.all !== all || itemTrades.item !== item.name) {
            itemTrades = { all, item: item.name, trades: findItemTrades(all, item.name) };
        }
        return itemTrades.trades;
    }

    const handlers: Handlers = {
        update,
        addAllToCart: () => { if (plan) { addPlanToCart(plan, deps.showRoute); } },
    };

    function update(): void {
        if (!state) { return; }
        const rates = deps.getRates() ?? NO_RATES;
        const trades = getItemTrades(state.item);
        const references = rankReferenceCurrencies(trades.filter(trade => isTradable(trade) && !deps.isHidden(trade)), rates);
        const reference = state.reference !== undefined && references.includes(state.reference) ? state.reference : references[0] ?? BASE_CURRENCY;
        const amount = toItemCount(Number(state.amount), state.unit, state.item.type);
        plan = planBulkPurchase([{ item: state.item.name, amount }], trades, createCurrencyConverter(rates, reference), { isHidden: deps.isHidden });
        render(dialogTemplate(state, { references, reference, amount, plan }, handlers), getDialogElement());
    }

    function open(item: BulkItem): void {
        const sameItem = state?.item.name === item.name;
        state = sameItem && state ? state : { item, amount: '1', unit: getMaxStackSize(item.type) > 1 ? 'stacks' : 'items', reference: undefined };
        const dialog = getDialogElement();
        openDialog(dialog, update);
        dialog.querySelector<HTMLInputElement>('#bulk-amount')?.select();
    }

    return { open };
}