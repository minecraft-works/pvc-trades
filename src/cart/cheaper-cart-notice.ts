/**
 * Cheaper cart notice (ADR-041 section 6): at the top of the cart dialog's
 * Cart tab, one line when the same items can be had for clearly less, or
 * when some can't be bought in full any more: "Save 40 % on 1 item", with
 * Review and × (hide this suggestion). Review lists one row per item: its
 * name as the table shows it (what you get), then what you give now
 * (struck) and suggested, each before its shops, with a chip for the
 * saving or the reason. One button makes the
 * swaps ("Swap 1 item", "Swap all 3 items"), and each row gets its own Swap
 * when there are several. A toast offers Undo, which restores the cart as
 * it was. The texts come from bulk/cheaper-cart-summary.ts.
 *
 * Loaded with app/cheaper-cart.ts after the first data load, and shown when the cart
 * dialog opens, drawn before it is painted (ADR-021, ADR-060).
 * The comparison (bulk/cheaper-cart.ts) runs again only when the cart, the
 * shop data or the exchange rates changed.
 *
 * @module cart/cheaper-cart-notice
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { RateSource } from '../bulk/bulk-rates.js';
import { applySwaps, type CartSwap, type CheaperCart, findCheaperCart } from '../bulk/cheaper-cart.js';
import {
    describeStopChange, describeSwapChip, describeSwapItem, describeSwapSide, getSuggestionKey, summarizeCheaperCart, swapAllLabel,
} from '../bulk/cheaper-cart-summary.js';
import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { renderTemplate } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import { cartStore } from '../stores/index.js';
import { getTradeKey } from '../trade-key.js';
import type { Item, Trade } from '../types.js';
import type { CartItem } from './cart-item.js';

const CONTAINER_ID = 'cheaper-cart';
const PANEL_ID = 'cheaper-cart-swaps';
const CART_DIALOG = '#cart-dialog';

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

/** What the notice's controls do */
interface Actions {
    readonly toggle: () => void;
    readonly dismiss: () => void;
    /** Make swaps; `index` is the row whose Swap was pressed */
    readonly swap: (swaps: readonly CartSwap[], index?: number) => void;
}

function swapTemplate(swap: CartSwap, reference: string, index: number, actions: Actions | undefined): TemplateResult {
    const conversions = blockConversionsStore.get();
    const item = describeSwapItem(swap, conversions);
    const now = describeSwapSide({ trades: swap.current.lines.map(line => line.trade), totals: swap.current.totals }, conversions);
    const next = describeSwapSide({ trades: swap.suggested.lines.map(line => line.trade), totals: swap.suggested.totals }, conversions);
    const chip = describeSwapChip(swap, reference);
    const stops = describeStopChange(swap.stopChange);
    return html`
        <li class="dialog-row cheaper-swap" data-item=${swap.name}>
            <p class="cheaper-swap-item">
                <span class="cheaper-swap-name">${item.name}</span>${item.enchantments
                    ? html`<span class="cheaper-swap-enchants" title=${item.enchantmentsTitle ?? nothing}>${item.enchantments}</span>`
                    : nothing}${stops ? html`<span class="cheaper-swap-stops" title="Shops to visit">${stops}</span>` : nothing}
            </p>
            <div class="cheaper-swap-lines">
                <p class="cheaper-swap-line cheaper-swap-now">
                    <span class="visually-hidden">Now: </span><span class="cheaper-swap-cost">${now.cost}</span>
                    <span class="cheaper-swap-shop">${now.shops}</span>
                </p>
                <p class="cheaper-swap-line cheaper-swap-new">
                    <span class="visually-hidden">Suggested: </span><span class="cheaper-swap-cost">${next.cost}</span>
                    <span class="cheaper-swap-shop">${next.shops}</span>
                    <span class="cheaper-chip cheaper-chip--${chip.kind}" title=${chip.title}>${chip.text}</span>
                </p>
            </div>
            ${actions ? html`
                <button type="button" class="dialog-button cheaper-swap-use" aria-label=${`Swap ${item.name}`} @click=${() => { actions.swap([swap], index); }}>Swap</button>
            ` : nothing}
        </li>
    `;
}

function noticeTemplate(cheaper: CheaperCart, expanded: boolean, actions: Actions): TemplateResult {
    const summary = summarizeCheaperCart(cheaper.swaps);
    const several = cheaper.swaps.length > 1;
    return html`
        <div class="cheaper-cart-bar ${summary.fixes ? 'cheaper-cart-bar--fix' : ''}">
            <span class="cheaper-cart-icon">${extraIcon('tag')}</span>
            <p class="cheaper-cart-summary">${summary.text}</p>
            <button type="button" class="cheaper-cart-review" aria-expanded=${String(expanded)} aria-controls=${PANEL_ID} @click=${actions.toggle}>
                Review${extraIcon('chevronDown')}
            </button>
            <button type="button" class="icon-button cheaper-cart-dismiss" aria-label="Hide suggestion" title="Hide suggestion" @click=${actions.dismiss}>${icon('close')}</button>
        </div>
        <div id=${PANEL_ID} class="cheaper-cart-panel" ?hidden=${!expanded}>
            <ol class="dialog-rows cheaper-swaps">
                ${cheaper.swaps.map((swap, index) => swapTemplate(swap, cheaper.reference, index, several ? actions : undefined))}
            </ol>
            <div class="cheaper-cart-actions">
                <button type="button" class="dialog-button dialog-button--primary cheaper-cart-use" @click=${() => { actions.swap(cheaper.swaps); }}>
                    ${swapAllLabel(cheaper.swaps.length)}
                </button>
            </div>
        </div>
    `;
}

/**
 * Whether the cart dialog is open
 * @returns True when it is
 */
function isCartDialogOpen(): boolean {
    return document.querySelector<HTMLDialogElement>(CART_DIALOG)?.open === true;
}

/**
 * Put the focus where the user can go on after the notice changed: the
 * next row's Swap, the button that makes the rest, Review, or the dialog's body
 * @param row - The row whose Swap was pressed, if any
 */
function focusAfterChange(row: number | undefined): void {
    if (!isCartDialogOpen()) { return; }
    const body = document.querySelector<HTMLElement>(`${CART_DIALOG} .dialog-body`);
    const container = document.querySelector<HTMLElement>(`#${CONTAINER_ID}`);
    if (!container || container.hidden) {
        body?.focus();
        return;
    }
    const panelOpen = container.querySelector<HTMLElement>(`#${PANEL_ID}`)?.hidden === false;
    if (!panelOpen) {
        container.querySelector<HTMLElement>('.cheaper-cart-review')?.focus();
        return;
    }
    const rows = [...container.querySelectorAll<HTMLElement>('.cheaper-swap-use')];
    const next = row === undefined ? undefined : rows[Math.min(row, rows.length - 1)];
    (next ?? container.querySelector<HTMLElement>('.cheaper-cart-use'))?.focus();
}

/**
 * Put the focus back once the notice has compared the changed cart: the
 * cart's change queued that comparison (app/cheaper-cart.ts), so a
 * microtask queued after it runs after it
 * @param row - The row whose Swap was pressed, if any
 */
function refocusAfterUpdate(row: number | undefined): void {
    queueMicrotask(() => { focusAfterChange(row); });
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
    /** The suggestion the user hid: it stays hidden until the suggestion changes */
    let dismissed: string | undefined;

    const actions: Actions = {
        toggle: () => {
            expanded = !expanded;
            draw();
        },
        dismiss: () => {
            dismissed = cheaper && getSuggestionKey(cheaper);
            draw();
            focusAfterChange(undefined);
        },
        swap,
    };

    function restore(previous: readonly CartItem[]): void {
        cartStore.replaceAll(previous);
        deps.renderCart();
        refocusAfterUpdate(undefined);
    }

    function swap(swaps: readonly CartSwap[], row?: number): void {
        // Keep each item's place in the route order (ADR-047), also for Undo
        const previous = cartStore.items.map(item => ({ ...item }));
        cartStore.replaceAll(applySwaps(previous, swaps));
        deps.renderCart();
        refocusAfterUpdate(row);
        showToast({ message: 'Cart updated', action: { label: 'Undo', run: () => { restore(previous); } } });
    }

    function draw(): void {
        const container = getContainer();
        if (!container) { return; }
        const shown = cheaper !== undefined && getSuggestionKey(cheaper) !== dismissed;
        if (!shown) { expanded = false; }
        container.hidden = !shown;
        renderTemplate(shown && cheaper ? noticeTemplate(cheaper, expanded, actions) : nothing, container);
    }

    function update(): void {
        const items = cartStore.items;
        const trades = deps.getTrades();
        const rates = deps.getRates();
        const signature = items.map(item => `${getTradeKey(item.trade)}*${String(item.quantity)}`).join('\n');
        if (inputs?.signature !== signature || inputs.trades !== trades || inputs.rates !== rates) {
            inputs = { signature, trades, rates };
            cheaper = findCheaperCart({
                items, trades, rates, blockConversions: blockConversionsStore.get(),
                getTrade: deps.getTrade, isExcluded: deps.isExcluded, isCurrency: deps.isCurrency,
            });
        }
        draw();
    }

    return { update };
}
