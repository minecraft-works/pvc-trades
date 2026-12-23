/**
 * The trade row context menu itself, loaded on demand (ADR-021) by
 * trade-context-menu.ts: what is in it (copy actions, per item a wiki link
 * and buy/sell searches, and hiding the shop or its owner) and copying with
 * `copyText()`. Placing and closing the menu is the shared popup's job.
 *
 * @module rendering/trade-context-menu-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { hideShop } from '../app/hidden-shops.js';
import { CONTEXT_MENU } from '../constants/thresholds.js';
import { copyText } from '../dialogs/copy-dialog.js';
import { type HiddenShop, hiddenShopKey } from '../search/hidden-shops.js';
import { ownerToHide, shopToHide } from '../search/hide-shop.js';
import type { SearchSide } from '../search/scope.js';
import { isAdminShop } from '../search/shop-filter.js';
import type { FilterResult } from '../search/trade-filter.js';
import { formatAdvertisement, formatChatMessages, formatCoordinatesList } from '../trade-share.js';
import type { Trade } from '../types.js';
import { getTradeItemLinks, type TradeItemLink } from '../wiki-link.js';
import { createMenuPopup, type MenuPosition } from './context-menu-popup.js';
import { icon } from './icons.js';
import { extraIcon } from './icons-extra.js';
import { replaceContent } from './render.js';

/** Searching one item of a trade by its exact name, as what to buy or what to pay with */
export interface ItemSearch {
    /** Whether the search would find a trade */
    readonly has: (side: SearchSide, name: string) => boolean;
    /** Run the search */
    readonly run: (side: SearchSide, name: string) => void;
}

/**
 * Label of the row that hides all shops of an owner
 * @param name - Owner
 * @returns e.g. "Hide all shops of Ann", or "Hide all admin shops"
 */
function ownerLabel(name: string): string {
    return isAdminShop({ shopOwner: name }) ? 'Hide all admin shops' : `Hide all shops of ${name}`;
}

/**
 * The Hide rows for the trades a menu acts on: the shop when they are all in
 * one shop, the owner when they are all theirs
 * @param trades - Trades the menu acts on
 * @param close - Closes the menu
 * @returns The rows, if any
 */
function hideRows(trades: readonly Trade[], close: () => void): TemplateResult | typeof nothing {
    const [first] = trades;
    if (!first) { return nothing; }
    const shop = shopToHide(first);
    const owner = ownerToHide(first);
    const oneShop = trades.every(trade => hiddenShopKey(shopToHide(trade)) === hiddenShopKey(shop));
    const oneOwner = owner !== undefined && trades.every(trade => trade.shopOwner?.toLowerCase() === owner.owner.toLowerCase());
    if (!oneShop && !oneOwner) { return nothing; }
    const row = (entry: HiddenShop, label: string, kind: string): TemplateResult => {
        const onClick = (): void => {
            close();
            hideShop(entry);
        };
        return html`<button type="button" role="menuitem" data-hide=${kind} title=${label} @click=${onClick}>${extraIcon('eyeOff')}<span>${label}</span></button>`;
    };
    return html`
        <div class="context-menu-heading" aria-hidden="true">Hide</div>
        ${oneShop ? row(shop, 'Hide this shop', 'shop') : nothing}
        ${oneOwner ? row(owner, ownerLabel(owner.owner), 'owner') : nothing}
    `;
}

/** The menu element and its opening */
export interface ContextMenuView {
    /** Open the menu for trades; closing it returns focus to `row` */
    readonly open: (results: readonly FilterResult[], position: MenuPosition, row: HTMLElement) => void;
}

/** What the menu's item actions need from the app */
export interface ContextMenuActions {
    /** Searches one item by its exact name, as what to buy or what to pay with */
    readonly itemSearch: ItemSearch;
}

/**
 * Create the menu. Its element is added to the page on first use.
 * @param actions - Item searches
 * @returns The menu's opener
 */
export function createContextMenuView(actions: ContextMenuActions): ContextMenuView {
    const { itemSearch } = actions;
    const popup = createMenuPopup();

    function open(results: readonly FilterResult[], position: MenuPosition, row: HTMLElement): void {
        popup.open({
            position,
            label: 'Trade actions',
            restoreFocusTo: row,
            content: (close, signal) => {
                // Refused, the menu closes first (the focus back on the row) and the copy dialog shows the text
                const closeFirst = (): void => { if (!signal.aborted) { close(true); } };
                const copy = async (text: string, label: string, button: HTMLElement): Promise<void> => {
                    if (!await copyText(text, { label, beforeFallback: closeFirst })) { return; }
                    replaceContent(button, html`${extraIcon('check')}<span>Copied</span>`);
                    setTimeout(closeFirst, CONTEXT_MENU.COPY_FEEDBACK_MS);
                };
                const onCopy = (text: string, label: string) => (event: Event): void => {
                    if (event.currentTarget instanceof HTMLElement) { void copy(text, label, event.currentTarget); }
                };

                const trades = results.map(result => result.trade);
                const suffix = results.length > 1 ? ` (${results.length} trades)` : '';
                // With several trades selected it is unclear which items to look up
                const single = trades.length === 1 ? trades[0] : undefined;
                const items = single ? getTradeItemLinks(single) : [];
                const copyButton = (kind: string, glyph: TemplateResult, caption: string, text: string): TemplateResult => {
                    const label = `Copy ${kind}${suffix}`;
                    const what = `${kind.charAt(0).toUpperCase()}${kind.slice(1)}${suffix}`;
                    return html`<button type="button" role="menuitem" class="context-menu-icon" data-copy=${kind} title=${label} aria-label=${label} @click=${onCopy(text, what)}>${glyph}<span>${caption}</span></button>`;
                };
                const searchButton = (side: SearchSide, name: string): TemplateResult => {
                    const found = itemSearch.has(side, name);
                    const action = side === 'buy' ? 'selling' : 'buying';
                    const label = found ? `Find shops ${action} ${name}` : `No shop is ${action} ${name}`;
                    const onClick = (): void => {
                        close(false);
                        itemSearch.run(side, name);
                    };
                    return html`<button type="button" role="menuitem" class="context-menu-search" data-search=${side} title=${label} aria-label=${label} ?disabled=${!found} @click=${onClick}>${side === 'buy' ? 'Buy' : 'Sell'}</button>`;
                };
                const itemRow = (item: TradeItemLink): TemplateResult => {
                    const { wiki } = item;
                    const label = wiki ? `Open wiki: ${wiki.name}` : '';
                    const name = wiki
                        ? html`<a role="menuitem" data-wiki href=${wiki.url} target="_blank" rel="noopener noreferrer" title=${label} aria-label=${label} @click=${() => { close(false); }}>${extraIcon('book')}<span>${item.name}</span></a>`
                        : html`<span class="context-menu-item-name">${item.name}</span>`;
                    return html`<div class="context-menu-item" role="none">${name}${searchButton('buy', item.name)}${searchButton('pay', item.name)}</div>`;
                };
                return html`
                    <div class="context-menu-heading" aria-hidden="true">Copy</div>
                    <div class="context-menu-actions" role="none">
                        ${copyButton('coordinates', icon('pin'), 'Location', formatCoordinatesList(trades))}
                        ${copyButton('chat message', extraIcon('chat'), 'Chat', formatChatMessages(results))}
                        ${copyButton('advertisement', extraIcon('megaphone'), 'Advert', formatAdvertisement(results))}
                    </div>
                    ${items.length > 0 ? html`<div class="context-menu-heading" aria-hidden="true">Items</div>` : nothing}
                    ${items.map(item => itemRow(item))}
                    ${hideRows(trades, () => { close(false); })}
                `;
            },
        });
    }

    return { open };
}
