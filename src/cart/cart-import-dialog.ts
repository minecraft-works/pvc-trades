/**
 * Cart import dialog (ADR-031): what a shared cart link holds, and the choice
 * to replace the cart, add to it or cancel. Loaded on demand (ADR-021).
 *
 * @module cart/cart-import-dialog
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { openDialog } from '../dialogs/index.js';
import { getElement } from '../rendering/dom.js';
import { replaceContent } from '../rendering/render.js';
import { describeTradeLine } from '../trade-line.js';
import type { ChangedTrade, ResolvedShare, SharedTrade } from './share-resolve.js';
import { describeKey, describeOldCost } from './share-resolve.js';

const IMPORT_DIALOG_ID = 'cart-import-dialog';

/** What to show and what the buttons do */
export interface CartImportOptions {
    readonly resolved: ResolvedShare;
    /** Title the sharer gave the cart, if any */
    readonly title: string | undefined;
    /** Number of trades in the cart now: with some, the user must choose between replacing and adding */
    readonly cartCount: number;
    /** Make the shared trades the whole cart */
    readonly onReplace: () => void;
    /** Add the shared trades to the cart */
    readonly onAdd: () => void;
}

function plural(count: number, noun: string): string {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function summaryOf(options: CartImportOptions): string {
    const { found, changed, missing } = options.resolved;
    const parts = [plural(found.length + changed.length + missing.length, 'trade')];
    if (changed.length > 0) { parts.push(`${plural(changed.length, 'price')} changed`); }
    if (missing.length > 0) { parts.push(`${missing.length} no longer sold`); }
    const title = options.title ? `“${options.title}”: ` : '';
    return `${title}${parts.join(' · ')}`;
}

/**
 * A shared trade as a shopping line, like the cart's: what you buy over its
 * shop (and a note), its price and the number of times on the right
 * @param item - Shared trade
 * @param note - Note under the shop, if any
 * @returns Row
 */
function tradeLine(item: SharedTrade, note: TemplateResult | typeof nothing): TemplateResult {
    const { trade, quantity } = item;
    const shop = trade.shopName ?? trade.shopOwner;
    const line = describeTradeLine(trade);
    return html`
        <li class="dialog-row cart-import-item">
            <span class="dialog-row-main">
                <span class="dialog-row-title"><strong class="trade-get">${line.get}</strong></span>
                ${shop ? html`<span class="dialog-row-meta cart-import-shop">${shop}</span>` : nothing}
                ${note}
            </span>
            <span class="dialog-row-figures cart-import-price">
                <span class="dialog-row-figure">${line.give}</span>
                <span class="dialog-row-meta cart-import-qty">×${quantity}</span>
            </span>
        </li>
    `;
}

function changedLine(item: ChangedTrade): TemplateResult {
    const was = describeOldCost(item.key);
    const note = was ? `Price changed, was ${was}` : 'Price changed';
    return tradeLine(item, html`<span class="dialog-row-meta cart-import-note changed">${note}</span>`);
}

function missingLine(key: string): TemplateResult {
    return html`
        <li class="dialog-row cart-import-item missing">
            <span class="dialog-row-main">
                <span class="dialog-row-title">${describeKey(key)}</span>
                <span class="dialog-row-meta cart-import-note gone">No longer available</span>
            </span>
        </li>
    `;
}

/**
 * The footer's buttons: Cancel first, the main choice last (full width on a phone)
 * @param options - The shared trades and what the buttons do
 * @param dialog - The dialog, closed by every button
 * @returns Buttons
 */
function actionsOf(options: CartImportOptions, dialog: HTMLDialogElement): TemplateResult {
    const { resolved, cartCount } = options;
    const choose = (action: () => void) => (): void => {
        dialog.close();
        action();
    };
    const cancel = html`<button type="button" class="dialog-button cart-import-cancel" @click=${(): void => { dialog.close(); }}>Cancel</button>`;
    if (resolved.items.length === 0) { return cancel; }
    if (cartCount === 0) {
        return html`${cancel}<button type="button" class="dialog-button dialog-button--primary cart-import-primary" autofocus @click=${choose(options.onReplace)}>Import</button>`;
    }
    return html`
        ${cancel}
        <button type="button" class="dialog-button cart-import-add" @click=${choose(options.onAdd)}>Add to cart</button>
        <button type="button" class="dialog-button dialog-button--primary cart-import-primary" autofocus @click=${choose(options.onReplace)}>Replace cart (${cartCount})</button>
    `;
}

function templateOf(options: CartImportOptions): TemplateResult {
    const { resolved, cartCount } = options;
    const empty = resolved.items.length === 0;
    return html`
        ${empty ? html`<p>None of these trades are sold any more.</p>` : nothing}
        <ul class="dialog-rows cart-import-list">
            ${resolved.found.map(item => tradeLine(item, nothing))}
            ${resolved.changed.map(item => changedLine(item))}
            ${resolved.missing.map(key => missingLine(key))}
        </ul>
        ${cartCount > 0 && !empty ? html`<p class="cart-import-warning">Your cart has ${plural(cartCount, 'trade')}. Replacing removes them.</p>` : nothing}
    `;
}

/**
 * Show the import dialog for a shared cart. Nothing changes until a button is pressed.
 * @param options - The shared trades and what the buttons do
 */
export function showCartImport(options: CartImportOptions): void {
    const dialog = getElement<HTMLDialogElement>(IMPORT_DIALOG_ID);
    const summary = summaryOf(options);
    openDialog(dialog, () => {
        getElement('cart-import-summary').textContent = summary;
        getElement('cart-import-title').title = `Shared Cart: ${summary}`;
        replaceContent(getElement('cart-import-content'), templateOf(options));
        replaceContent(getElement('cart-import-actions'), actionsOf(options, dialog));
    });
}
