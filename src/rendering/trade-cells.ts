/**
 * Cells of a trade row: lit-html templates for the item, cost, deal, stock
 * and distance columns. Store-free: the row's deal, watchlist state
 * and handlers come in as a {@link TradeRowView}.
 *
 * @module rendering/trade-cells
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { RowTrend } from '../history/price-trend.js';
import { getItemFacts, withoutLeadingSize } from '../item-facts.js';
import { getWorldId } from '../map/worlds.js';
import { getRealStock, isAdminShop } from '../search/shop-filter.js';
import { highlightSegments } from '../search/text-match.js';
import type { FilterResult } from '../search/trade-filter.js';
import { getCostDisplayInfo } from '../trade-cost.js';
import type { Item, Trade, TradeEnchantment } from '../types.js';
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
    /** The map art it gives: its picture was sent (true), nobody sent it yet (false), not map art (undefined) (ADR-049) */
    readonly hasMapArt: boolean | undefined;
    readonly isFavorite: boolean;
    readonly starClass: string;
    /** ' in-cart' when the trade is in the cart, else '' */
    readonly inCartClass: string;
    /** How many of the trade are in the cart (0: none), shown as a badge on the button */
    readonly cartQuantity: number;
    /** Distance from the origin of the Dist column, in overworld blocks */
    readonly distance: number;
    readonly onStarClick: (event: Event) => void;
    readonly onCartClick: (event: Event) => void;
    /** Right-click on the cart button: one less in the cart */
    readonly onCartContextMenu: (event: MouseEvent) => void;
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
 * Badge listing the enchantments of the cell's items, abbreviated (“Mending · Unb III”);
 * the ones the search found come first, in full and highlighted, so a long list
 * cut off with an ellipsis still shows them. The tooltip lists them all in full.
 * @param enchantments - Enchantments of the cell's items
 * @param matched - Identifiers of the enchantments the search found
 * @param regex - Search highlight, if the query matched this cell
 * @returns The badge, or nothing without enchantments
 */
export function getEnchantBadge(enchantments: readonly TradeEnchantment[] | undefined, matched?: readonly string[], regex?: RegExp): TemplateResult | typeof nothing {
    if (!enchantments || enchantments.length === 0) { return nothing; }
    const isMatched = (enchantment: TradeEnchantment): boolean => matched?.includes(enchantment.id) === true;
    const ordered = [...enchantments.filter(enchantment => isMatched(enchantment)), ...enchantments.filter(enchantment => !isMatched(enchantment))];
    const parts = ordered.map((enchantment, index) => {
        const separator = index > 0 ? ' · ' : '';
        if (!isMatched(enchantment)) { return html`${separator}${enchantment.short}`; }
        const { label } = enchantment;
        // A level typed in digits ("unbreaking 3") does not match the numeral: mark the whole label
        const marked = regex && highlightSegments(label, regex).some(segment => segment.match) ? highlight(label, regex) : mark(label);
        return html`${separator}${marked}`;
    });
    const title = `Enchantments: ${enchantments.map(enchantment => enchantment.label).join(', ')}`;
    return html`<span class="item-enchants" title="${title}">${parts}</span>`;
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

/**
 * The map art icon (ADR-049): opens the picture players sent, greyed for map art nobody sent yet
 * @param hasMapArt - Whether its picture was sent; undefined when it isn't map art
 * @returns The button, or nothing
 */
function mapArtButton(hasMapArt: boolean | undefined): TemplateResult | typeof nothing {
    if (hasMapArt === undefined) { return nothing; }
    const label = hasMapArt ? 'Map art picture' : 'Map art: nobody sent its picture yet';
    return html`<button class="map-art-icon" ?disabled=${!hasMapArt} title=${label} aria-label=${label}></button>`;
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
 * Tooltip of the stock cell: a full or nearly full chest (ADR-038), or an admin shop's placeholder
 * @param t - Trade
 * @param realStock - Its stock, undefined for an admin shop
 * @returns The title, or `nothing`
 */
function getStockTitle(t: Trade, realStock: number | undefined): string | typeof nothing {
    if (t.chestFull === true) { return CHEST_FULL_TITLE; }
    if (t.roomLimit !== undefined) { return `The chest is nearly full: room for ${t.roomLimit} trade${t.roomLimit === 1 ? '' : 's'} only`; }
    return realStock === undefined ? 'Admin shop: unlimited stock' : nothing;
}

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
    // A renamed item shows as its type with the seller's name (the label): dirt named "Diamond" is Dirt “Diamond”
    const shownName = t.resultTypeName ?? displayName;
    const resultName = highlight(withoutLeadingSize(shownName, getItemFacts(t.resultItem).size), wantRegex);
    const resultLabel = getResultLabel(t.resultLabel, shownName, wantRegex);
    const giveRegex = matchCost ? view.giveRegex : undefined;
    const costDisplay = highlight(withoutLeadingSize(costName, getItemFacts(t.item1).size), giveRegex);
    const costItems = [t.item1, t.item2];
    const { devClass, devText, dealTitle } = view.deal;
    // A full chest (ADR-038) strikes its stock through in the sold-out colour: a word ("Full")
    // read as fully stocked, and "Chest full" doesn't fit the phone column
    const full = t.chestFull === true;
    const stockClass = t.displayStock === 0 || full ? 'no-stock' : 'in-stock';
    // Admin shops report a placeholder: their stock is unlimited
    const realStock = getRealStock(t);
    const stockTitle = getStockTitle(t, realStock);
    const starTitle = view.isFavorite ? 'Stop watching' : 'Watch: alert when its price drops';

    return html`
        <button class="col ${view.starClass} touch-reach" role="gridcell" data-item="${t.resultName}" title="${starTitle}" aria-label="${starTitle}: ${t.resultName}" @click=${view.onStarClick}><span class="row-glyph">★</span></button>
        <span class="col result-amt" role="gridcell">${displayAmount}</span>
        <span class="col result-name" role="gridcell" title="${resultLabel.title}">${getFactBadge([t.resultItem], 'size')}<span class="name-text">${resultName}</span>${resultLabel.content}${getEnchantBadge(t.enchantments, result.resultEnchantMatches, wantRegex)}${trendButton(view.trend)}${getFactBadge([t.resultItem], 'restriction')}${infoButton([t.resultItem], 'result')}${mapArtButton(view.hasMapArt)}</span>
        <span class="col cost-amt" role="gridcell">${costAmt}</span>
        <span class="col cost-name" role="gridcell" title="${costTitle}">${getFactBadge(costItems, 'size')}<span class="name-text">${costDisplay}</span>${getEnchantBadge(t.costEnchantments, result.costEnchantMatches, giveRegex)}${getFactBadge(costItems, 'restriction')}${infoButton(costItems, 'cost')}</span>
        <span class="col dev ${devClass}" role="gridcell" title="${dealTitle}">${devText}</span>
        <span class="col stock ${stockClass}" ?data-full=${full} role="gridcell" title=${stockTitle}>${realStock ?? '∞'}</span>
        <span class="col coord distance" role="gridcell" title="${getDistanceTitle(t)}">${Math.round(view.distance)}</span>
        <button class="col add-to-cart-btn touch-reach${view.inCartClass}" role="gridcell" data-trade-key="${view.tradeKey}" data-qty=${view.cartQuantity > 0 ? String(view.cartQuantity) : nothing} title="Add to cart (+ on a focused row); right-click removes one" aria-label="Add ${resultLabel.title} to cart" @click=${view.onCartClick} @contextmenu=${view.onCartContextMenu}><span class="row-glyph">+</span></button>
    `;
}
