/**
 * Cells of a trade row: lit-html templates for the item, cost, deal, stock
 * and distance columns. Store-free: the row's deal, watchlist state
 * and handlers come in as a {@link TradeRowView}.
 *
 * @module rendering/trade-cells
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { getItemFacts, withoutLeadingSize } from '../item-facts.js';
import { getWorldId } from '../map/map-math.js';
import { getOverworldDistanceFromOrigin } from '../routing/route-optimizer.js';
import { getRealStock, isAdminShop } from '../search/shop-filter.js';
import { highlightSegments } from '../search/text-match.js';
import { getCostDisplayInfo, getUnitPriceText } from '../trade-cost.js';
import type { FilterResult, Item, RowTrend, Trade } from '../types.js';
import { icon } from './icons.js';

/** How the deal column shows a trade's price compared with other shops */
export interface DealDisplay {
    readonly devClass: string;
    readonly devText: string;
    readonly dealTitle: string;
}

/** Everything a trade row shows besides the trade itself */
export interface TradeRowView {
    readonly tradeKey: string;
    readonly wantRegex: RegExp | undefined;
    readonly giveRegex: RegExp | undefined;
    readonly deal: DealDisplay;
    /** The pair's change over the last hour, if it moved */
    readonly trend: RowTrend | undefined;
    readonly isFavorite: boolean;
    readonly starClass: string;
    /** ' in-cart' when the trade is in the cart, else '' */
    readonly inCartClass: string;
    readonly onStarClick: (event: Event) => void;
    readonly onCartClick: (event: Event) => void;
}

/**
 * Per-item price badge for the cost cell
 * @param t - Trade
 * @param displayAmount - Number of items received (shulker contents counted)
 * @returns The badge, or nothing
 */
function getUnitPrice(t: Trade, displayAmount: number): TemplateResult | typeof nothing {
    const text = getUnitPriceText(t, displayAmount);
    return text ? html`<span class="unit-price" title="Price per item">${text}</span>` : nothing;
}

/**
 * A search match
 * @param text - Matched text
 * @returns The text in a <mark>
 */
function mark(text: string): TemplateResult {
    return html`<mark>${text}</mark>`;
}

/**
 * Text with the search matches wrapped in <mark>
 * @param text - Text to show
 * @param regex - Search highlight, if the query matched this text
 * @returns The text, highlighted when there is a regex
 */
function highlight(text: string, regex: RegExp | undefined): TemplateResult | string {
    if (!regex) { return text; }
    const parts = highlightSegments(text, regex).map(segment => segment.match ? mark(segment.text) : segment.text);
    return html`${parts}`;
}

/**
 * Shop name and owner for the distance cell's tooltip
 * @param t - Trade
 * @returns A new line with the shop, or an empty string when the owner is unknown
 */
function getShopTitle(t: Trade): string {
    if (!t.shopOwner) { return ''; }
    if (isAdminShop(t)) { return t.shopName ? `\n${t.shopName} (admin shop)` : '\nAdmin shop'; }
    return t.shopName ? `\n${t.shopName} by ${t.shopOwner}` : `\nShop of ${t.shopOwner}`;
}

/**
 * The seller's name for a shulker box or bundle, shown after the item name
 * @param label - Seller-given name, if any
 * @param displayName - Item name shown in the cell
 * @param regex - Search highlight, if the Buying query matched
 * @returns The label (nothing without one) and the cell's tooltip
 */
function getResultLabel(label: string | undefined, displayName: string, regex: RegExp | undefined): { content: TemplateResult | typeof nothing; title: string } {
    if (!label) { return { content: nothing, title: displayName }; }
    return {
        content: html`<span class="item-label" title="Name the seller gave it">“${highlight(label, regex)}”</span>`,
        title: `${displayName} “${label}”`,
    };
}

/**
 * Badge with a fact from the lore of the shown items, e.g. the area a protection block covers
 * @param items - Items of the cell
 * @param kind - Which fact: the size comes before the name, a restriction after it
 * @returns The badge, or nothing when the lore has no such fact
 */
function getFactBadge(items: readonly (Item | undefined)[], kind: 'size' | 'restriction'): TemplateResult | typeof nothing {
    const facts = items.flatMap(item => {
        const fact = item ? getItemFacts(item)[kind] : undefined;
        return fact === undefined ? [] : [fact];
    });
    return facts.length > 0 ? html`<span class="item-tag item-tag-${kind}" title="From the item's lore">${facts.join(' + ')}</span>` : nothing;
}

/**
 * Check if an item has additional details (lore or enchantments)
 * @param item - Item to check for lore or enchantments
 * @returns True if the item has lore or enchantments
 */
function itemHasDetails(item: Item): boolean {
    const hasLore = Boolean(item.lore && item.lore.length > 0);
    const hasEnchants = Boolean(item.enchant && Object.keys(item.enchant).length > 0);
    return hasLore || hasEnchants;
}

/**
 * A details button, when the items have lore or enchantments
 * @param items - Items of the cell
 * @param side - Which side's details it opens
 * @returns The button, or nothing
 */
function infoButton(items: readonly (Item | undefined)[], side: 'result' | 'cost'): TemplateResult | typeof nothing {
    return items.some(item => item !== undefined && itemHasDetails(item))
        ? html`<button class="info-icon" data-info="${side}" title="View details" aria-label="View details">${icon('info')}</button>`
        : nothing;
}

/**
 * A trend arrow that opens the result's details with the price history
 * @param trend - The pair's trend, if known
 * @returns The button, or nothing
 */
function trendButton(trend: RowTrend | undefined): TemplateResult | typeof nothing {
    return trend
        ? html`<button class="trend-icon trend-${trend.direction}" data-info="result" title="${trend.label}" aria-label="${trend.label}">${trend.text}</button>`
        : nothing;
}

/** What the distance tooltip adds for a shop outside the overworld */
const WORLD_NOTES: Readonly<Record<string, string>> = {
    the_nether: ' (Nether; distance shown in overworld blocks)',
    the_end: ' (The End)',
};

/**
 * Tooltip of the distance cell: coordinates, the world when it is not the overworld, and the shop
 * @param t - Trade
 * @returns Tooltip text
 */
function getDistanceTitle(t: Trade): string {
    return `X: ${t.x}, Y: ${t.y}, Z: ${t.z}${WORLD_NOTES[getWorldId(t.world)] ?? ''}${getShopTitle(t)}`;
}

/** Tooltip of a full chest's stock and deal cells (ADR-038) */
export const CHEST_FULL_TITLE = 'Chest full: the shop can\'t take your payment. Not counted in prices.';

/**
 * Build the content of a trade row
 * @param result - Filter result containing trade and match data
 * @param view - The row's deal, watchlist and cart state, highlights and handlers
 * @returns Template for the row's cells
 */
export function buildTradeRowTemplate(result: FilterResult, view: TradeRowView): TemplateResult {
    const { trade: t, matchResult, matchCost, displayName, displayAmount } = result;
    const { costAmt, costName, costTitle } = getCostDisplayInfo(t);
    const wantRegex = matchResult ? view.wantRegex : undefined;
    const resultName = highlight(withoutLeadingSize(displayName, getItemFacts(t.resultItem).size), wantRegex);
    const resultLabel = getResultLabel(t.resultLabel, displayName, wantRegex);
    const costDisplay = highlight(withoutLeadingSize(costName, getItemFacts(t.item1).size), matchCost ? view.giveRegex : undefined);
    const costItems = [t.item1, t.item2];
    const { devClass, devText, dealTitle } = view.deal;
    // A full chest (ADR-038) strikes its stock through in the sold-out colour: a word ("Full")
    // read as fully stocked, and "Chest full" doesn't fit the phone column
    const full = t.chestFull === true;
    const stockClass = t.displayStock === 0 || full ? 'no-stock' : 'in-stock';
    // Admin shops report a placeholder: their stock is unlimited
    const realStock = getRealStock(t);
    let stockTitle: string | typeof nothing = realStock === undefined ? 'Admin shop: unlimited stock' : nothing;
    if (full) { stockTitle = CHEST_FULL_TITLE; }
    const starTitle = view.isFavorite ? 'Stop watching' : 'Watch: alert when its price drops';

    return html`
        <button class="col ${view.starClass}" role="gridcell" data-item="${t.resultName}" title="${starTitle}" aria-label="${starTitle}: ${t.resultName}" @click=${view.onStarClick}>★</button>
        <span class="col result-amt" role="gridcell">${displayAmount}</span>
        <span class="col result-name" role="gridcell" title="${resultLabel.title}">${getFactBadge([t.resultItem], 'size')}<span class="name-text">${resultName}</span>${resultLabel.content}${trendButton(view.trend)}${getFactBadge([t.resultItem], 'restriction')}${infoButton([t.resultItem], 'result')}</span>
        <span class="col cost-amt" role="gridcell">${costAmt}</span>
        <span class="col cost-name" role="gridcell" title="${costTitle}">${getFactBadge(costItems, 'size')}<span class="name-text">${costDisplay}</span>${getFactBadge(costItems, 'restriction')}${infoButton(costItems, 'cost')}${getUnitPrice(t, displayAmount)}</span>
        <span class="col dev ${devClass}" role="gridcell" title="${dealTitle}">${devText}</span>
        <span class="col stock ${stockClass}" ?data-full=${full} role="gridcell" title=${stockTitle}>${realStock ?? '∞'}</span>
        <span class="col coord distance" role="gridcell" title="${getDistanceTitle(t)}">${Math.round(getOverworldDistanceFromOrigin(t))}</span>
        <button class="col add-to-cart-btn${view.inCartClass}" role="gridcell" data-trade-key="${view.tradeKey}" title="Add to cart (+ on a focused row)" aria-label="Add ${t.resultName} to cart" @click=${view.onCartClick}>+</button>
    `;
}
