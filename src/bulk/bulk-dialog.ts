/**
 * Bulk dialog (ADR-041): "I need N of X" (buy) or "I have N of X" (sell).
 * Opened from the bulk button in the Buying or Paying search field, loaded
 * on demand (ADR-021) by app/bulk-trade.ts. The amount comes first, set
 * with a stepper in items, stacks or shulker boxes (bulk-amount-view.ts):
 * it takes the focus on opening, so nothing above it can grow and opening
 * never scrolls the body; when the search names several items a picker
 * (bulk-chips-view.ts) follows it. The title names the item as the table
 * does. The plan
 * (bulk-plan.ts, bulk-sell.ts) is redrawn on every change: one row per
 * shop, and the footer sums it up next to "Add to cart", which sets the
 * cart quantities so the Route tab can plan the trip. Offers in different
 * currencies are ranked in the one most of them use; each row and the total
 * keep their own. A sale is planned in one currency to get paid in, the
 * one most buyers pay in unless another is picked (bulk-chips-view.ts), so
 * its amounts are exact; "Any currency" compares them at the rates.
 *
 * @module bulk/bulk-dialog
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { refreshCartButtonStates } from '../cart/index.js';
import { getMaxStackSize } from '../chest-space.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { isTradable } from '../library.js';
import { icon } from '../rendering/icons.js';
import { renderTemplate } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import { cartStore } from '../stores/index.js';
import type { Item, Trade } from '../types.js';
import { toBaseUnit } from '../valuation/item-identity.js';
import { getBlockOf } from '../valuation/rate-presentation.js';
import { BASE_CURRENCY } from '../valuation/valuation-model.js';
import { type AmountInput, amountTemplate } from './bulk-amount-view.js';
import { fitPayoutRow, payoutPickerTemplate, variantPickerTemplate } from './bulk-chips-view.js';
import { type BulkItem, getAmountUnits, parseBulkAmount, toItemCount } from './bulk-item.js';
import { type BulkPlan, findItemTrades, planBulkPurchase } from './bulk-plan.js';
import { needTemplate } from './bulk-plan-view.js';
import { createCurrencyConverter, NO_RATES, rankPayoutCurrencies, rankReferenceCurrencies, type RateSource } from './bulk-rates.js';
import { type BulkSalePlan, findItemBuyers, findPayoutCurrencies, type PayoutCurrency, planBulkSale } from './bulk-sell.js';
import { describeSaleAnnouncement, describeSaleTotal, summarizeSale } from './bulk-sell-summary.js';
import { saleTemplate } from './bulk-sell-view.js';
import { type BulkItemTitle, describeAnnouncement, describePlanTotal, summarizeNeed } from './bulk-summary.js';
import type { BulkVariant } from './bulk-variants.js';

const DIALOG_ID = 'bulk-dialog';

/** Quiet time after the last change before the new total is announced */
const ANNOUNCE_DELAY_MS = 700;

/** Buying the item, or selling it */
export type BulkMode = 'buy' | 'sell';

/** What the dialog needs from the app */
export interface BulkDialogDeps {
    /** All current trades */
    readonly getTrades: () => readonly Trade[];
    /** Whether a trade is in a shop the player hid (ADR-042): plans never use it */
    readonly isHidden: (trade: Readonly<Trade>) => boolean;
    /** Exchange rates of the current shop data, undefined before the first load */
    readonly getRates: () => RateSource | undefined;
    /** What counts as money (`createCurrencyTest`): offers paid (or buyers paying) in goods are only used when nothing else is there */
    readonly isCurrency: (item: Readonly<Item>) => boolean;
    /** Core currencies in base units (`getCoreCurrencies()`): the default payout on a tie */
    readonly coreCurrencies: readonly string[];
    /** Open the cart on its Route tab */
    readonly showRoute: () => void;
    /** Show a shop on the map, over the dialog */
    readonly openShop: (trade: Trade) => void;
}

/** What to open the dialog on */
export interface BulkRequest {
    readonly mode: BulkMode;
    /** The items to choose from, best match first (`findBulkVariants`); at least one */
    readonly variants: readonly BulkVariant[];
}

/** The dialog's opener */
export interface BulkDialog {
    /** Open the dialog for one of some items, the first chosen */
    readonly open: (request: BulkRequest) => void;
}

interface State extends AmountInput {
    readonly mode: BulkMode;
    readonly variants: readonly BulkVariant[];
    /** The chosen variant */
    index: number;
    /** When selling: the currency picked to get paid in, {@link ANY_CURRENCY}, or undefined for the default */
    payout: string | undefined;
    /** What the live region last said */
    announcement: string;
}

/** A sale planned in any currency, at the exchange rates */
const ANY_CURRENCY = '*';

/** A buy or a sale plan; a sale with the currencies to get paid in and the chosen one (undefined: any) */
type AnyPlan = { readonly mode: 'buy'; readonly plan: BulkPlan }
    | { readonly mode: 'sell'; readonly plan: BulkSalePlan; readonly payouts: readonly PayoutCurrency[]; readonly payout: string | undefined };

/**
 * The currency a sale is paid in: the one picked, else the one most buyers pay in
 * @param choice - What was picked: a currency, {@link ANY_CURRENCY} or nothing
 * @param payouts - The currencies the buyers pay in, default first
 * @returns Valuation name, or undefined for any currency (also when no buyer pays money)
 */
function resolvePayout(choice: string | undefined, payouts: readonly PayoutCurrency[]): string | undefined {
    if (choice === ANY_CURRENCY) { return undefined; }
    return payouts.find(payout => payout.name === choice)?.name ?? payouts[0]?.name;
}

const TITLES: Readonly<Record<BulkMode, string>> = { buy: 'Buy in bulk', sell: 'Sell in bulk' };

/**
 * The dialog element, added to the page on first use
 * @returns The dialog
 */
function getDialogElement(): HTMLDialogElement {
    const existing = document.querySelector<HTMLDialogElement>(`#${DIALOG_ID}`);
    if (existing) { return existing; }
    const dialog = document.createElement('dialog');
    dialog.id = DIALOG_ID;
    dialog.className = 'app-dialog app-dialog--tall bulk-dialog';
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
 * @param mode - Buying it, or selling it
 * @returns A hint, or undefined
 */
function equivalenceHint(item: BulkItem, mode: BulkMode): string | undefined {
    // A named, enchanted or lore-bearing item is only ever itself
    if (item.stack !== undefined) { return undefined; }
    const conversions = blockConversionsStore.get();
    const base = toBaseUnit(item.name, 1, conversions);
    const block = base.amount > 1 ? undefined : getBlockOf(item.name, conversions);
    if (mode === 'sell') {
        if (base.amount > 1) { return `Shops buying ${base.name} count too: ${base.amount} make a ${item.name}.`; }
        return block ? `Shops buying ${block.name} count too, as ${block.multiplier} ${item.name}.` : undefined;
    }
    if (base.amount > 1) { return `${base.name} counts too: ${base.amount} make a ${item.name}.`; }
    return block ? `${block.name} counts too, as ${block.multiplier} ${item.name}.` : undefined;
}

/** What the dialog shows besides its inputs */
interface View {
    readonly title: BulkItemTitle;
    /** Items to buy or sell */
    readonly amount: number;
    readonly planned: AnyPlan;
    /** The amount field takes the focus (a fine pointer: a phone would open its keyboard over the plan) */
    readonly focusAmount: boolean;
    /** The payout row: currencies it shows collapsed, and whether More is open */
    readonly payoutRow: { readonly shown: number; readonly expanded: boolean };
}

/** What the dialog's controls do */
interface Handlers {
    /** Plan again after an input changed */
    readonly changed: () => void;
    /** Choose another item */
    readonly choose: (index: number) => void;
    /** Choose the currency to get paid in; undefined for any */
    readonly choosePayout: (payout: string | undefined) => void;
    /** Show or hide the rest of the payout currencies */
    readonly togglePayouts: () => void;
    readonly addToCart: () => void;
    readonly openShop: (trade: Trade) => void;
}

function titleTemplate(mode: BulkMode, title: BulkItemTitle): TemplateResult {
    const item = [title.name, title.enchantments].filter(Boolean).join(' ');
    const full = [title.name, title.enchantmentsTitle ?? title.enchantments].filter(Boolean).join(' ');
    return html`
        <h2 id="bulk-title" class="dialog-title bulk-title" aria-label=${`${TITLES[mode]}: ${item}`} title=${`${TITLES[mode]}: ${full}`}>${TITLES[mode]}
            <span class="dialog-subtitle"><span class="bulk-title-name">${title.name}</span>${title.enchantments
                ? html` <span class="bulk-enchants">${title.enchantments}</span>`
                : nothing}</span>
        </h2>
    `;
}

/**
 * The footer's summary and total of a plan
 * @param view - The plan and what it is for
 * @returns Summary ("128 Diamond · 2 shops", "Sell 128 Diamond · 3 shops") and the total texts; no summary when it trades nothing
 */
function describeFooter(view: View): { readonly summary: string | undefined; readonly total: ReturnType<typeof describePlanTotal> } {
    const { planned } = view;
    if (planned.mode === 'sell') {
        return { summary: view.amount > 0 ? summarizeSale(planned.plan, view.title.name) : undefined, total: describeSaleTotal(planned.plan, blockConversionsStore.get()) };
    }
    const [need] = planned.plan.needs;
    return { summary: view.amount > 0 && need ? summarizeNeed(need, view.title.name) : undefined, total: describePlanTotal(planned.plan, blockConversionsStore.get()) };
}

function footerTemplate(view: View, addToCart: () => void): TemplateResult {
    const { summary, total } = describeFooter(view);
    const detail = summary ? total.detail ?? '' : '';
    // Always its three lines, one line each (dialog.css): the footer holds still while the plan changes; the full texts in the tooltips
    return html`
        <div class="dialog-footer">
            <p class="dialog-summary bulk-summary">
                <span class="dialog-summary-label bulk-count" title=${summary ?? nothing}>${summary ?? ''}</span>
                <strong class="dialog-summary-total bulk-total" title=${summary ? total.title ?? total.total : nothing}>${summary ? total.total : ''}</strong>
                <span class="dialog-summary-detail bulk-total-detail" title=${detail ? total.title ?? 'All of it at the exchange rates' : nothing}>${detail}</span>
            </p>
            <button type="button" class="dialog-button dialog-button--primary bulk-add" ?disabled=${!summary} @click=${addToCart}>${icon('cart')}<span>Add to cart</span></button>
        </div>
    `;
}

/**
 * The plan's rows, or what to do first
 * @param view - The plan
 * @param openShop - Shows a shop on the map
 * @returns Template
 */
function planTemplate(view: View, openShop: (trade: Trade) => void): TemplateResult {
    const { planned } = view;
    if (planned.mode === 'sell') {
        return view.amount > 0 ? saleTemplate(planned.plan, view.title.name, openShop) : html`<p class="bulk-empty">How many do you have?</p>`;
    }
    const [need] = planned.plan.needs;
    return view.amount > 0 && need ? needTemplate(need, view.title.name, openShop) : html`<p class="bulk-empty">How many do you need?</p>`;
}

/**
 * The dialog's content: the item, the amount controls, the plan and the footer
 * @param current - The inputs, changed by the controls
 * @param view - The item's title and the plan
 * @param handlers - What the controls do
 * @returns Template
 */
function dialogTemplate(current: State, view: View, handlers: Handlers): TemplateResult {
    const item = current.variants[current.index]?.item;
    const hint = item && equivalenceHint(item, current.mode);
    return html`
        <header class="dialog-header">
            ${titleTemplate(current.mode, view.title)}
            <button type="button" class="dialog-close" aria-label="Close" @click=${closeDialog}>${icon('close')}</button>
        </header>
        <div class="dialog-body bulk-body" tabindex="-1" ?autofocus=${!view.focusAmount}>
            ${hint ? html`<p class="dialog-hint bulk-hint">${hint}</p>` : nothing}
            ${amountTemplate(current, { units: getAmountUnits(item?.type ?? ''), autofocus: view.focusAmount, update: handlers.changed })}
            ${variantPickerTemplate(current.variants, current.index, handlers.choose)}
            ${view.planned.mode === 'sell'
                ? payoutPickerTemplate({ ...view.payoutRow, payouts: view.planned.payouts, chosen: view.planned.payout, choose: handlers.choosePayout, toggle: handlers.togglePayouts })
                : nothing}
            <section class="bulk-plan" aria-label="Plan">${planTemplate(view, handlers.openShop)}</section>
        </div>
        ${footerTemplate(view, handlers.addToCart)}
        <p class="visually-hidden bulk-status" aria-live="polite">${current.announcement}</p>
    `;
}

/**
 * Set the cart quantity of every trade of a plan to its purchases (adding
 * the trades that are not in the cart yet), then say so
 * @param planned - The plan
 * @param showRoute - Opens the cart's Route tab, the toast's action
 */
function addPlanToCart(planned: AnyPlan, showRoute: () => void): void {
    const lines = planned.mode === 'sell' ? planned.plan.lines : planned.plan.needs.flatMap(need => need.lines);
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

/** What a plan is made from */
interface PlanInput {
    readonly deps: BulkDialogDeps;
    readonly current: State;
    readonly variant: BulkVariant;
    /** The item's sellers (buying) or buyers (selling) */
    readonly trades: readonly Trade[];
}

/**
 * Plan the dialog's inputs: buying, or selling in the payout currency
 * @param input - The inputs, the chosen item and its trades
 * @returns The plan
 */
function computePlan(input: PlanInput): AnyPlan {
    const { deps, current, variant, trades } = input;
    const rates = deps.getRates() ?? NO_RATES;
    const blockConversions = blockConversionsStore.get();
    const usable = trades.filter(trade => isTradable(trade) && !deps.isHidden(trade));
    const amount = toItemCount(parseBulkAmount(current.amount), current.unit, variant.item.type);
    const order = { amount, item: variant.item.name, stack: variant.item.stack };
    const options = { isHidden: deps.isHidden, isCurrency: deps.isCurrency, blockConversions };
    // Offers in different currencies are ranked in the one most of them are paid (or pay) in
    if (current.mode === 'sell') {
        const payouts = findPayoutCurrencies(order, trades, { ...options, core: deps.coreCurrencies });
        const payout = resolvePayout(current.payout, payouts);
        // Paid in one currency, the amounts stay exact; in any, they are compared at the rates
        const [reference = BASE_CURRENCY] = payout === undefined ? rankPayoutCurrencies(usable, rates, blockConversions) : [payout];
        return { payouts, payout, mode: 'sell', plan: planBulkSale(order, trades, createCurrencyConverter(rates, reference, blockConversions), { ...options, payout }) };
    }
    const [reference = BASE_CURRENCY] = rankReferenceCurrencies(usable, rates, blockConversions);
    return { mode: 'buy', plan: planBulkPurchase([order], trades, createCurrencyConverter(rates, reference, blockConversions), options) };
}

/**
 * Draw the dialog, with as many payout currencies in one row as fit
 * @param input - The inputs, the plan, whether More is open and what the controls do
 * @param input.current - The inputs
 * @param input.planned - The plan
 * @param input.expanded - More was pressed in the payout row
 * @param input.handlers - What the controls do
 */
function drawDialog(input: { readonly current: State; readonly planned: AnyPlan; readonly expanded: boolean; readonly handlers: Handlers }): void {
    const { current, planned, expanded, handlers } = input;
    const variant = current.variants[current.index];
    if (!variant) { return; }
    const amount = toItemCount(parseBulkAmount(current.amount), current.unit, variant.item.type);
    const focusAmount = globalThis.matchMedia('(pointer: fine)').matches;
    fitPayoutRow(getDialogElement(), (shown) => {
        renderTemplate(dialogTemplate(current, { amount, focusAmount, planned, payoutRow: { shown, expanded }, title: variant.title }, handlers), getDialogElement());
    });
}

const sameVariants = (a: readonly BulkVariant[], b: readonly BulkVariant[]): boolean =>
    a.length === b.length && a.every((variant, index) => variant.key === b[index]?.key);

/**
 * A unit that makes sense for an item: the one chosen, else stacks of an item that stacks
 * @param item - The item
 * @param unit - The unit chosen so far
 * @returns The unit
 */
function unitFor(item: BulkItem | undefined, unit?: AmountInput['unit']): AmountInput['unit'] {
    const units = getAmountUnits(item?.type ?? '');
    if (unit && units.some(option => option.unit === unit)) { return unit; }
    return getMaxStackSize(item?.type ?? '') > 1 ? 'stacks' : 'items';
}

/**
 * Create the dialog; its element is added to the page on first opening
 * @param deps - Trades, exchange rates, the route and the map
 * @returns The opener
 */
export function createBulkDialog(deps: BulkDialogDeps): BulkDialog {
    let state: State | undefined;
    let planned: AnyPlan | undefined;
    /** More was pressed in the payout row */
    let payoutsExpanded = false;
    let announceTimer: ReturnType<typeof setTimeout> | undefined;
    /** The item's trades (sellers or buyers), found once per item, mode and set of trades */
    let itemTrades: { readonly all: readonly Trade[]; readonly id: string; readonly trades: readonly Trade[] } | undefined;

    function getItemTrades(mode: BulkMode, variant: BulkVariant): readonly Trade[] {
        const all = deps.getTrades();
        const id = `${mode}|${variant.key}`;
        if (itemTrades?.all !== all || itemTrades.id !== id) {
            const item = { item: variant.item.name, stack: variant.item.stack };
            itemTrades = { all, id, trades: mode === 'buy' ? findItemTrades(all, item, blockConversionsStore.get()) : findItemBuyers(all, item, blockConversionsStore.get()) };
        }
        return itemTrades.trades;
    }

    const handlers: Handlers = {
        changed: () => {
            update();
            clearTimeout(announceTimer);
            announceTimer = setTimeout(announce, ANNOUNCE_DELAY_MS);
        },
        choose: (index) => {
            if (!state || index === state.index) { return; }
            state.index = index;
            state.unit = unitFor(state.variants[index]?.item, state.unit);
            state.payout = undefined;
            payoutsExpanded = false;
            handlers.changed();
        },
        togglePayouts: () => {
            payoutsExpanded = !payoutsExpanded;
            draw();
            getDialogElement().querySelector<HTMLElement>('.bulk-chip-more')?.focus();
        },
        choosePayout: (payout) => {
            if (!state) { return; }
            state.payout = payout ?? ANY_CURRENCY;
            handlers.changed();
        },
        addToCart: () => { if (planned) { addPlanToCart(planned, deps.showRoute); } },
        openShop: deps.openShop,
    };

    function update(): void {
        const variant = state?.variants[state.index];
        if (!state || !variant) { return; }
        planned = computePlan({ deps, variant, current: state, trades: getItemTrades(state.mode, variant) });
        draw();
    }

    /** Draw the current plan, the payout row fitted to one row */
    function draw(): void {
        if (state && planned) { drawDialog({ handlers, planned, current: state, expanded: payoutsExpanded }); }
    }

    function announce(): void {
        const name = state?.variants[state.index]?.title.name;
        if (!state || !planned || name === undefined || !getDialogElement().open) { return; }
        const conversions = blockConversionsStore.get();
        const said = planned.mode === 'sell' ? describeSaleAnnouncement(planned.plan, name, conversions) : describeAnnouncement(planned.plan, name, conversions);
        state.announcement = parseBulkAmount(state.amount) > 0 ? said : '';
        update();
    }

    function open(request: BulkRequest): void {
        const same = state?.mode === request.mode && sameVariants(state.variants, request.variants);
        state = same && state ? state : { ...request, index: 0, payout: undefined, amount: '1', unit: unitFor(request.variants[0]?.item), announcement: '' };
        if (!same) { payoutsExpanded = false; }
        state.announcement = '';
        clearTimeout(announceTimer);
        openDialog(getDialogElement(), update);
        // Measured again now that the dialog is open
        draw();
        if (document.activeElement instanceof HTMLInputElement && document.activeElement.id === 'bulk-amount') { document.activeElement.select(); }
    }

    return { open };
}
