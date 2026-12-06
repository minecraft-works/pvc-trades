/**
 * Cheaper cart notice (ADR-041 section 6): at the top of the cart dialog's
 * Cart tab, a line when the same items can be had for clearly less, or when
 * some trades of the cart cannot be made any more. Review lists the swaps per
 * item, each with its own Use, and "Use cheaper cart" makes them all; a toast
 * offers Undo, which restores the cart as it was.
 *
 * Loaded with app/cheaper-cart.ts when the cart dialog first opens (ADR-021).
 * The comparison (bulk/cheaper-cart.ts) runs again only when the cart, the
 * shop data or the exchange rates changed.
 *
 * @module cart/cheaper-cart-notice
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import type { RateSource } from '../bulk/bulk-rates.js';
import { applySwaps, type CartSwap, CHEAPER_CART, type CheaperCart, type CostSummary, findCheaperCart } from '../bulk/cheaper-cart.js';
import { currencyDisplayName, formatAmount, formatQuantity } from '../formatting.js';
import { showToast } from '../rendering/toast.js';
import { cartStore } from '../stores/index.js';
import { getTradeKey } from '../trade-key.js';
import type { CartItem, Item, Trade } from '../types.js';

const CONTAINER_ID = 'cheaper-cart';
const SWAPS_ID = 'cheaper-cart-swaps';
/** Shop names listed per side of a swap before "+N" */
const MAX_SHOP_NAMES = 2;

/** What the notice needs from the app */
export interface CheaperCartNoticeDeps {
    /** All current trades */
    readonly getTrades: () => readonly Trade[];
    /** The current trade with a trade key */
    readonly getTrade: (key: string) => Trade | undefined;
    /** Exchange rates of the current shop data */
    readonly getRates: () => RateSource;
    /** Redraw the cart's lines after the cart changed */
    readonly renderCart: () => void;
    /** Trades never to suggest (hidden shops) */
    readonly isExcluded?: (trade: Trade) => boolean;
    /** What counts as money in a cost, as in the bulk buy planner */
    readonly isCurrency?: (item: Readonly<Item>) => boolean;
}

/** The notice */
export interface CheaperCartNotice {
    /** Compare again if the cart, trades or rates changed, and redraw */
    readonly update: () => void;
}

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * A value in the reference currency, in its base unit: a saving of 64
 * Emerald reads as that, not as "7 Emerald block"
 * @param value - Amount of the reference currency
 * @param reference - Reference currency
 * @param estimated - Whether a rate was estimated
 * @returns e.g. "≈ 14 Diamond"
 */
function formatValue(value: number, reference: string, estimated: boolean): string {
    return `${estimated ? '≈ ' : ''}${formatAmount(value)} ${currencyDisplayName(reference)}`;
}

/**
 * The notice's element, added at the top of the Cart tab on first use
 * @returns The element, or undefined without a cart dialog
 */
function getContainer(): HTMLElement | undefined {
    const existing = document.querySelector<HTMLElement>(`#${CONTAINER_ID}`);
    if (existing) { return existing; }
    const tab = document.querySelector('#tab-content-cart');
    if (!tab) { return undefined; }
    const container = document.createElement('section');
    container.id = CONTAINER_ID;
    container.className = 'cheaper-cart';
    container.setAttribute('aria-label', 'Cheaper cart');
    tab.prepend(container);
    return container;
}

/**
 * The shops of some trades, by shop name or owner
 * @param trades - Trades
 * @returns e.g. "Carrot shop 1, Carrot shop 2 +1"
 */
function shopNames(trades: readonly Trade[]): string {
    const names = [...new Set(trades.map(trade => trade.shopName ?? trade.shopOwner ?? 'Shop'))];
    const listed = names.slice(0, MAX_SHOP_NAMES).join(', ');
    const more = names.length - MAX_SHOP_NAMES;
    return more > 0 ? `${listed} +${String(more)}` : listed;
}

/**
 * A cost: per currency as the cart lists it, and in the reference currency when that says more
 * @param cost - Cost
 * @param reference - Reference currency
 * @returns e.g. "80× Emerald (≈ 0.5 Diamond)"
 */
function costText(cost: CostSummary, reference: string): string {
    const totals = cost.totals.map(part => formatQuantity(part.amount, currencyDisplayName(part.name))).join(' + ');
    const inReference = cost.totals.length === 1 && cost.totals[0]?.name.toLowerCase() === reference.toLowerCase();
    if (cost.value === undefined || (inReference && !cost.estimated)) { return totals; }
    return `${totals} (${formatValue(cost.value, reference, cost.estimated)})`;
}

/**
 * How the cart's stops change
 * @param change - Stops after minus before
 * @returns e.g. "1 stop fewer", or undefined for no change
 */
function stopText(change: number): string | undefined {
    if (change < 0) { return `${plural(-change, 'stop')} fewer`; }
    return change > 0 ? plural(change, 'more stop') : undefined;
}

/**
 * The notice's line: the saving, and the lines it replaces because they cannot be made
 * @param cheaper - The cheaper cart
 * @returns Text
 */
function summaryText(cheaper: CheaperCart): string {
    const count = cheaper.unavailable;
    const trades = count === 1 ? '1 trade' : `${String(count)} trades`;
    if (cheaper.saving < CHEAPER_CART.MIN_SAVING) {
        return `${trades} in your cart can't be made in full: ${count === 1 ? 'a replacement is' : 'replacements are'} available`;
    }
    const percent = Math.round(cheaper.savingShare * 100);
    const share = percent >= 1 ? ` (−${String(percent)} %)` : '';
    const saving = `Cheaper cart: save ${formatValue(cheaper.saving, cheaper.reference, cheaper.estimated)}${share}`;
    return count > 0 ? `${saving} · replaces ${trades} that can't be made in full` : saving;
}

/**
 * The difference a swap makes to the price
 * @param swap - The swap
 * @param reference - Reference currency
 * @returns e.g. "−48 Emerald" or "+12 Emerald", or nothing when the cart lines have no price
 */
function savingTemplate(swap: CartSwap, reference: string): TemplateResult | typeof nothing {
    if (swap.saving === undefined) { return nothing; }
    const estimated = swap.current.estimated || swap.suggested.estimated;
    const amount = formatValue(Math.abs(swap.saving), reference, estimated);
    const dearer = swap.saving < 0;
    return html`<span class="cheaper-swap-saving ${dearer ? 'cheaper-swap-saving--dearer' : ''}">${dearer ? '+' : '−'}${amount}</span>`;
}

/** What the review's buttons do */
interface Actions {
    /** Make swaps, then say so in a toast with Undo */
    readonly use: (swaps: readonly CartSwap[], message: string) => void;
}

function swapTemplate(swap: CartSwap, reference: string, actions: Actions): TemplateResult {
    const { current, suggested } = swap;
    const now = [shopNames(current.lines.map(line => line.trade)), costText(current, reference)];
    if (current.unavailable > 0) { now.push(`${plural(current.unavailable, 'trade')} sold out or short`); }
    const next = [shopNames(suggested.lines.map(line => line.trade)), costText(suggested, reference)];
    if (suggested.shortfall > 0) { next.push(`${suggested.shortfall.toLocaleString('en-US')} short`); }
    const stops = stopText(swap.stopChange);
    if (stops) { next.push(stops); }
    const use = (): void => { actions.use([swap], `Switched ${swap.name} to the suggested shops`); };
    return html`
        <li class="dialog-row cheaper-swap" data-item=${swap.name}>
            <span class="cheaper-swap-info">
                <strong>${swap.wanted.toLocaleString('en-US')} ${swap.name}</strong>
                <span class="cheaper-swap-now">Now: ${now.join(' · ')}</span>
                <span class="cheaper-swap-new">Suggested: ${next.join(' · ')}</span>
            </span>
            ${savingTemplate(swap, reference)}
            <button type="button" class="dialog-button cheaper-swap-use" aria-label=${`Use the suggested shops for ${swap.name}`} @click=${use}>Use</button>
        </li>
    `;
}

function reviewTemplate(cheaper: CheaperCart, actions: Actions): TemplateResult {
    const { before, after } = cheaper.stops;
    const saves = cheaper.saving >= CHEAPER_CART.MIN_SAVING;
    const useAll = (): void => { actions.use(cheaper.swaps, saves ? 'Switched to the cheaper cart' : "Replaced the trades that can't be made"); };
    return html`
        <ol id=${SWAPS_ID} class="dialog-rows cheaper-swaps">${cheaper.swaps.map(swap => swapTemplate(swap, cheaper.reference, actions))}</ol>
        <div class="cheaper-cart-actions">
            ${cheaper.estimated ? html`<span class="dialog-hint">≈: some exchange rates are estimates.</span>` : nothing}
            ${before === after ? nothing : html`<span class="dialog-hint">Stops: ${before} → ${after}</span>`}
            <button type="button" class="dialog-button dialog-button--primary cheaper-cart-use" @click=${useAll}>${saves ? 'Use cheaper cart' : 'Use replacements'}</button>
        </div>
    `;
}

function noticeTemplate(cheaper: CheaperCart, expanded: boolean, toggle: () => void, actions: Actions): TemplateResult {
    return html`
        <div class="cheaper-cart-notice">
            <p class="cheaper-cart-summary">${summaryText(cheaper)}</p>
            <button type="button" class="dialog-button cheaper-cart-review" aria-expanded=${String(expanded)} aria-controls=${SWAPS_ID} @click=${toggle}>
                ${expanded ? 'Hide' : 'Review'}
            </button>
        </div>
        ${expanded ? reviewTemplate(cheaper, actions) : nothing}
    `;
}

/**
 * Create the notice; its element is added to the Cart tab on the first update
 * @param deps - Trades, rates and the cart's redraw
 * @returns The notice
 */
export function createCheaperCartNotice(deps: CheaperCartNoticeDeps): CheaperCartNotice {
    let inputs: { readonly signature: string; readonly trades: readonly Trade[]; readonly rates: RateSource } | undefined;
    let cheaper: CheaperCart | undefined;
    let expanded = false;

    const actions: Actions = { use };

    function restore(previous: readonly CartItem[]): void {
        cartStore.replaceAll(previous);
        deps.renderCart();
    }

    function use(swaps: readonly CartSwap[], message: string): void {
        const previous = cartStore.items.map(({ trade, quantity }) => ({ trade, quantity }));
        cartStore.replaceAll(applySwaps(previous, swaps));
        deps.renderCart();
        // The button is gone with its swap: keep the focus in the dialog
        document.querySelector<HTMLElement>('#cart-dialog .dialog-body')?.focus();
        showToast({ message, action: { label: 'Undo', run: () => { restore(previous); } } });
    }

    function draw(): void {
        const container = getContainer();
        if (!container) { return; }
        if (!cheaper) { expanded = false; }
        container.hidden = !cheaper;
        render(cheaper ? noticeTemplate(cheaper, expanded, toggle, actions) : nothing, container);
    }

    function toggle(): void {
        expanded = !expanded;
        draw();
    }

    function update(): void {
        const items = cartStore.items;
        const trades = deps.getTrades();
        const rates = deps.getRates();
        const signature = items.map(item => `${getTradeKey(item.trade)}*${String(item.quantity)}`).join('\n');
        if (inputs?.signature !== signature || inputs.trades !== trades || inputs.rates !== rates) {
            inputs = { signature, trades, rates };
            cheaper = findCheaperCart({ items, trades, rates, getTrade: deps.getTrade, isExcluded: deps.isExcluded, isCurrency: deps.isCurrency });
        }
        draw();
    }

    return { update };
}
