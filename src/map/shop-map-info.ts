/**
 * Results map overlay: the selected shop or player, with a button that
 * lists their trades, and the shop's matching trades, each with a + that
 * adds it to the cart.
 *
 * @module map/shop-map-info
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { bookmarkDisplayLabel, type BookmarkItem } from '../bookmarks/bookmark-item.js';
import { RESULTS_MAP } from '../constants/thresholds.js';
import { getResultTitle } from '../formatting.js';
import { createAddToCartHandler } from '../rendering/cart-button.js';
import { renderTemplate, replaceContent } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import type { DeviationResult } from '../search/deviation.js';
import { isAdminShop, type ShopFilter } from '../search/shop-filter.js';
import type { ShopSummary } from '../search/shop-summary.js';
import type { FilterResult } from '../search/trade-filter.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import type { ResultShop } from './result-shops.js';

/**
 * Add the "All N trades →" button for a shop or player, or "sold out" when
 * none of their trades is in stock
 * @param element - Overlay element
 * @param summary - Shop or owner summary with the filter and trade count
 * @param title - Button tooltip
 * @param onShowTrades - Called with the filter when the button is clicked
 */
function appendTradesAction(element: HTMLElement, summary: ShopSummary, title: string, onShowTrades: (filter: ShopFilter) => void): void {
    const { filter, tradeCount } = summary;
    if (!filter) { return; }
    if (tradeCount === 0) {
        // Sold-out trades are hidden from the results, so there is nothing to list
        const soldOut = document.createElement('span');
        soldOut.className = 'map-shop-sold-out';
        soldOut.textContent = 'sold out';
        element.append(soldOut);
        return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-shop-trades-btn touch-reach';
    button.textContent = tradeCount === 1 ? '1 trade →' : `All ${tradeCount} trades →`;
    button.title = title;
    button.addEventListener('click', () => onShowTrades(filter));
    element.append(button);
}

/**
 * Show the shop's name and owner over the map, with a button that lists all
 * trades of the shop. Hidden when the owner is unknown.
 * @param element - Overlay element
 * @param summary - Shop at the opened location
 * @param onShowTrades - Called with the shop's filter when the button is clicked
 */
function renderShopInfo(element: HTMLElement, summary: ShopSummary | undefined, onShowTrades: (filter: ShopFilter) => void): void {
    element.replaceChildren();
    const owner = summary?.shopOwner;
    element.classList.toggle('hidden', owner === undefined);
    if (!summary || owner === undefined) { return; }

    const name = document.createElement('strong');
    name.className = 'map-shop-name';
    name.textContent = summary.shopName ?? owner;
    const ownerElement = document.createElement('span');
    ownerElement.className = 'map-shop-owner';
    if (summary.shopName) {
        ownerElement.textContent = isAdminShop(summary) ? 'Admin shop' : `by ${owner}`;
        element.append(name, ownerElement);
    } else {
        ownerElement.textContent = 'Shop of';
        element.append(ownerElement, name);
    }
    const title = summary.filter?.shop ? `Show only trades from ${summary.filter.shop}` : `Show only trades from shops of ${owner}`;
    appendTradesAction(element, summary, title, onShowTrades);
}

/**
 * Show the selected player over the map, with a button listing the trades of
 * all their shops when they have any
 * @param element - Overlay element
 * @param name - Player name
 * @param shops - The player's shops, if any
 * @param onShowTrades - Called with the owner filter when the button is clicked
 */
export function renderPlayerInfo(element: HTMLElement, name: string, shops: ShopSummary | undefined, onShowTrades: (filter: ShopFilter) => void): void {
    element.replaceChildren();
    element.classList.remove('hidden');
    const label = document.createElement('span');
    label.className = 'map-shop-owner';
    label.textContent = 'Player';
    const nameElement = document.createElement('strong');
    nameElement.className = 'map-shop-name';
    nameElement.textContent = name;
    element.append(label, nameElement);
    if (shops) { appendTradesAction(element, shops, `Show only trades from shops of ${name}`, onShowTrades); }
}

/**
 * One matching trade of a shop on the results map, give → get
 * @param result - The result
 * @param deviation - Its Deal %, if known
 * @returns List item with the trade, its deal and a + for the cart
 */
function resultItem(result: FilterResult, deviation: DeviationResult | undefined): TemplateResult {
    const { trade, displayAmount } = result;
    const displayName = getResultTitle(trade, result.displayName);
    let tone = '';
    if (deviation?.isGood !== undefined) { tone = deviation.isGood ? 'good-deal' : 'bad-deal'; }
    const label = `Add ${displayName} to cart`;
    const line = describeTradeLine(trade, { get: { amount: displayAmount, name: result.displayName } });
    return html`<li>
        <span class="map-result-text trade-line">${tradeLineTemplate(line)}</span>
        <span class="map-result-deal ${tone}">${deviation?.text ?? ''}</span>
        <button type="button" class="map-result-add touch-reach" title="Add to cart" aria-label=${label} @click=${createAddToCartHandler(trade)}>+</button>
    </li>`;
}

/**
 * Show a shop of the results map: its name and "All N trades →", and the
 * results it has (the first few), each with its Deal % and a + for the cart
 * @param element - Overlay element
 * @param shop - The shop and its matching trades
 * @param summary - The shop at its location, for the name and the button
 * @param actions - What the buttons do
 * @param actions.onShowTrades - List all the shop's trades
 * @param actions.getDeviation - A trade's Deal %, if known
 */
export function renderResultShopInfo(
    element: HTMLElement,
    shop: ResultShop,
    summary: ShopSummary | undefined,
    actions: { readonly onShowTrades: (filter: ShopFilter) => void; readonly getDeviation: (trade: Trade) => DeviationResult | undefined },
): void {
    if (shop.kind === 'place' && shop.shopName !== undefined) {
        element.classList.remove('hidden');
        replaceContent(element, html`<strong class="map-shop-name">${shop.shopName}</strong>`);
        return;
    }
    renderShopInfo(element, summary, actions.onShowTrades);
    // A shop opened from elsewhere (the cart, a flip) may have none of the results
    if (shop.results.length === 0) { return; }
    element.classList.remove('hidden');
    const shown = shop.results.slice(0, RESULTS_MAP.MAX_SHOP_TRADES);
    const more = shop.results.length - shown.length;
    const list = document.createElement('ul');
    list.className = 'map-shop-results';
    const moreItem = more > 0 ? html`<li class="map-result-more">and ${more} more</li>` : nothing;
    renderTemplate(html`${shown.map(result => resultItem(result, actions.getDeviation(result.trade)))}${moreItem}`, list);
    element.append(list);
}

/**
 * Show a selected bookmark over the map with quick Edit and Hide actions
 * @param element - Overlay element
 * @param bookmark - Selected bookmark
 * @param actions - Edit and hide callbacks
 * @param actions.onEdit - Open the bookmark in the edit dialog
 * @param actions.onDisable - Hide the bookmark from map and in-game
 */
export function renderBookmarkInfo(
    element: HTMLElement,
    bookmark: BookmarkItem,
    actions: { readonly onEdit: (bookmark: BookmarkItem) => void; readonly onDisable: (bookmark: BookmarkItem) => void },
): void {
    element.classList.remove('hidden');
    const title = bookmarkDisplayLabel(bookmark);
    replaceContent(element, html`
        <div class="bookmark-info-header">
            <span class="bookmark-swatch" style=${`--bm-color: ${bookmark.color}`} aria-hidden="true"></span>
            <strong class="map-shop-name">${title}</strong>
        </div>
        <div class="bookmark-info-actions">
            <button type="button" class="map-shop-trades-btn touch-reach" @click=${() => { actions.onEdit(bookmark); }}>Edit</button>
            <button type="button" class="map-shop-trades-btn touch-reach" @click=${() => { actions.onDisable(bookmark); }}>Hide</button>
        </div>
    `);
}
