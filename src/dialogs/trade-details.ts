/**
 * Trade Details Dialog
 * 
 * Displays detailed information about a trade's cost and result items,
 * including enchantments and lore.
 * 
 * @module dialogs/trade-details
 */

import { html, nothing, type TemplateResult } from 'lit-html';
import type { DirectiveResult } from 'lit-html/directive.js';
import { keyed } from 'lit-html/directives/keyed.js';

import { getEnchantmentLabel } from '../enchantments.js';
import { cleanLoreLine, isCosmeticEnchant } from '../item-facts.js';
import { replaceContent } from '../rendering/render.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import { configStore } from '../stores/config-store.js';
import { trendStore } from '../stores/trend-store.js';
import type { Item,Trade } from '../types.js';
import { getPairPrice } from '../valuation/item-identity.js';
import { getItemName, isFilledShulker, isShulkerContentLine, parseShulkerContents } from '../valuation/item-names.js';
import { getShulkerContentWikiLink } from '../wiki-link.js';
import { openDialog } from './dialog-utilities.js';

/** Independent shops a pair needs for a price trend when config.json doesn't say */
const DEFAULT_MIN_ITEM_SHOPS = 2;

// ============================================================================
// Formatting Helpers
// ============================================================================

/**
 * Group identical lore lines (shulker boxes list one line per stack)
 * @param lore - Raw lore lines
 * @returns Unique plain-text lines (colour codes and bullets removed, blank lines dropped)
 *          with how often each occurs, in first-seen order
 */
function groupLoreLines(lore: readonly string[]): { line: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const raw of lore) {
        const line = cleanLoreLine(raw);
        if (line) { counts.set(line, (counts.get(line) ?? 0) + 1); }
    }
    return [...counts].map(([line, count]) => ({ line, count }));
}

/**
 * Lore lines, identical lines grouped with a count
 * @param lore - Raw lore lines
 * @returns Template for the lore block, or nothing without lore
 */
function renderLore(lore: readonly string[] | undefined): TemplateResult | typeof nothing {
    if (!lore || lore.length === 0) { return nothing; }
    const lines = groupLoreLines(lore).map(({ line, count }) => {
        const repeat = count > 1 ? html` <span class="trade-detail-lore-count">×${count}</span>` : nothing;
        return html`<span class="trade-detail-lore-line">${line}${repeat}</span>`;
    });
    return html`<div class="trade-detail-lore">${lines}</div>`;
}

/**
 * One enchantment with its level; one that only makes the item glow says so
 * @param item - Item carrying the enchantment
 * @param name - Raw enchantment identifier
 * @param level - Enchantment level
 * @returns Template for the enchantment line
 */
function renderEnchant(item: Readonly<Item>, name: string, level: number): TemplateResult {
    if (isCosmeticEnchant(item.type, name)) {
        return html`<span class="trade-detail-enchant" title="${getEnchantmentLabel(name, level)}: only makes the item glow">Glint effect</span>`;
    }
    return html`<span class="trade-detail-enchant">${getEnchantmentLabel(name, level)}</span>`;
}

/**
 * Enchantments with their levels
 * @param item - Item whose enchantments to render
 * @returns Template for the enchantments block, or nothing without enchantments
 */
function renderEnchants(item: Readonly<Item>): TemplateResult | typeof nothing {
    const entries = item.enchant ? Object.entries(item.enchant) : [];
    if (entries.length === 0) { return nothing; }
    return html`<div class="trade-detail-enchants">${entries.map(([name, level]) => renderEnchant(item, name, level))}</div>`;
}

/**
 * What a filled shulker box holds, each item linked to its wiki page when it is a vanilla item
 * @param item - Item stack
 * @returns The "Contains …" line, or nothing for anything but a filled shulker box
 */
function renderContents(item: Item): TemplateResult | typeof nothing {
    const contents = isFilledShulker(item) ? parseShulkerContents(item.lore ?? []).items : [];
    if (contents.length === 0) { return nothing; }
    const parts = contents.map((content, index) => {
        const wiki = getShulkerContentWikiLink(content);
        const name = wiki
            ? html`<a href=${wiki.url} target="_blank" rel="noopener noreferrer" title="Open wiki: ${wiki.name}">${content.name}</a>`
            : content.name;
        return html`${index > 0 ? ', ' : ''}${content.total * item.amount}× ${name}`;
    });
    return html`<div class="trade-detail-contents">Contains ${parts}</div>`;
}

/**
 * Render item details for the trade details dialog
 * @param item - The item to render details for
 * @returns Template with item name, contents summary, lore lines, and enchantments
 */
function renderItemDetails(item: Item): TemplateResult {
    // The contents line already says what a shulker box's lore lists
    const lore = isFilledShulker(item) ? item.lore?.filter(line => !isShulkerContentLine(line)) : item.lore;
    return html`
        <div class="trade-detail-item">
            <div class="trade-detail-name">${getItemName(item)}</div>
            ${renderContents(item)}${renderLore(lore)}${renderEnchants(item)}
        </div>
    `;
}

// ============================================================================
// Price History
// ============================================================================

/**
 * Show the price history of a trade's pair in its slot, loading the chart
 * code on demand (ADR-029). Failures collapse the slot.
 * @param slot - Slot in the dialog content, reserving the chart's space while it loads
 * @param trade - Trade whose pair to show
 * @param historyUrl - Base URL of the history Worker
 */
async function showPriceHistory(slot: HTMLElement, trade: Trade, historyUrl: string): Promise<void> {
    try {
        const { renderPriceHistory } = await import('../history/price-history-view.js');
        const minShops = configStore.get().analysis.minIndependentShopsPerItem ?? DEFAULT_MIN_ITEM_SHOPS;
        // The pair's hourly change (of its cheapest price), so the details say the same as the arrow that may have opened them
        await renderPriceHistory(slot, { trade, historyUrl, minShops, hourTrend: trendStore.forPair(trade, '1h'), snapshot: trendStore.snapshot });
    } catch (error) {
        console.warn('Failed to show the price history:', error);
        slot.hidden = true;
    }
}

/**
 * A slot for the price history when the trade's pair can have one (history
 * configured, single-cost trade). It is busy and keeps the chart's space
 * while the history loads, so the dialog does not grow when the chart
 * arrives. Keyed per opening, so a slot never shows the previous trade's chart.
 * @param trade - Trade shown
 * @param opening - Number of this opening of the dialog
 * @returns Slot template, or nothing
 */
function historySlot(trade: Trade, opening: number): DirectiveResult | typeof nothing {
    if (configStore.get().historyUrl === undefined || !getPairPrice(trade, blockConversionsStore.get())) { return nothing; }
    return keyed(opening, html`<section class="trade-detail-history" aria-label="Price history" aria-busy="true"></section>`);
}

/**
 * Fill the slot from {@link historySlot}, if the content has one
 * @param content - Dialog content
 * @param trade - Trade shown
 */
function startPriceHistory(content: Element, trade: Trade): void {
    const { historyUrl } = configStore.get();
    const slot = content.querySelector<HTMLElement>('.trade-detail-history');
    if (historyUrl !== undefined && slot) {
        void showPriceHistory(slot, trade, historyUrl);
    }
}

// ============================================================================
// Map Art
// ============================================================================

/**
 * Whether players can send the looks of an item from the game (ADR-049): a filled map, a bundle of any colour
 * @param type - Item type
 * @returns True for map art
 */
function isMapArtType(type: string): boolean {
    return type === 'FILLED_MAP' || type.endsWith('BUNDLE');
}

/**
 * A hidden slot for the pictures of map art the trade gives, shown once
 * pictures are found. Keyed per opening, like the history slot.
 * @param trade - Trade shown
 * @param isResult - Whether the dialog shows what you get
 * @param opening - Number of this opening of the dialog
 * @returns Slot template, or nothing
 */
function mapArtSlot(trade: Trade, isResult: boolean, opening: number): DirectiveResult | typeof nothing {
    if (!isResult || configStore.get().historyUrl === undefined || !isMapArtType(trade.resultItem.type)) { return nothing; }
    return keyed(opening, html`<section class="trade-detail-map-art" aria-label="Map art" hidden></section>`);
}

/**
 * Fill the slot from {@link mapArtSlot}, if the content has one, loading its code on demand
 * @param content - Dialog content
 * @param trade - Trade shown
 */
function startMapArt(content: Element, trade: Trade): void {
    const { historyUrl } = configStore.get();
    const slot = content.querySelector<HTMLElement>('.trade-detail-map-art');
    if (historyUrl === undefined || !slot) { return; }
    void import('../map-art/map-art-view.js')
        .then(({ renderMapArt }) => renderMapArt(slot, trade, historyUrl))
        .catch((error: unknown) => { console.warn('Failed to show the map art:', error); });
}

// ============================================================================
// Trade Details Popover
// ============================================================================

/**
 * Options for opening the trade details popover
 */
export interface TradeDetailsOptions {
    /** Function to look up a trade by its key */
    getTrade: (key: string) => Trade | undefined;
}

/**
 * Create a trade details popover handler
 * 
 * @param options - Configuration options
 * @returns Function to open the popover for a specific trade row
 */
export function createTradeDetailsHandler(options: TradeDetailsOptions): (row: HTMLElement, isResult: boolean) => void {
    const { getTrade } = options;
    /** Counts openings, so every opening gets a fresh history slot */
    let openings = 0;
    // Its ✕ is part of the dialog's kept frame (index.html): wired once, not at every opening
    const closeButton = document.querySelector('#trade-details-dialog #close-trade-details');
    closeButton?.addEventListener('click', () => { closeButton.closest('dialog')?.close(); });

    return function openTradeDetailsPopover(row: HTMLElement, isResult: boolean): void {
        const tradeKey = row.dataset['tradeKey'];
        if (!tradeKey) { return; }

        const trade = getTrade(tradeKey);
        if (!trade) { return; }

        const dialog = document.querySelector<HTMLDialogElement>('#trade-details-dialog');
        if (!dialog) { return; }

        const titleElement = dialog.querySelector('#trade-details-title');
        const contentElement = dialog.querySelector('#trade-details-content');
        if (!titleElement || !contentElement) { return; }

        replaceContent(titleElement, html`Item Details<span class="dialog-subtitle">${isResult ? 'What you get' : 'What you pay'}</span>`);

        const items = isResult ? [trade.resultItem] : [trade.item1, ...(trade.item2 ? [trade.item2] : [])];
        openings++;
        replaceContent(contentElement, html`${items.map(item => renderItemDetails(item))}${mapArtSlot(trade, isResult, openings)}${historySlot(trade, openings)}`);
        startMapArt(contentElement, trade);
        startPriceHistory(contentElement, trade);

        openDialog(dialog);
    };
}
