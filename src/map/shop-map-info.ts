/**
 * Shop map overlay: the selected shop or player, with a button that lists
 * their trades.
 *
 * @module map/shop-map-info
 */

import { isAdminShop, type ShopSummary } from '../search/shop-filter.js';
import type { ShopFilter } from '../types.js';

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
    button.className = 'map-shop-trades-btn';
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
export function renderShopInfo(element: HTMLElement, summary: ShopSummary | undefined, onShowTrades: (filter: ShopFilter) => void): void {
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
