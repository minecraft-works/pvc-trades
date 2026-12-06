/**
 * What the help dialog explains, as data: sections of entries, each a sample
 * drawn with the trade table's own classes (so the colours match) and a short
 * text. A feature adds its line to the section it belongs to.
 *
 * @module dialogs/help-content
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { PRICE_GRAPH } from '../constants.js';
import { icon } from '../rendering/icons.js';
import { TRADE_FILTERS } from '../search/scope.js';

/** One line of the help: a symbol or control and what it means */
export interface HelpEntry {
    /** The symbol, drawn as it appears in the app */
    readonly sample: TemplateResult | string;
    /** Read by screen readers instead of the sample, for samples that are icons or colours */
    readonly name?: string;
    readonly text: TemplateResult | string;
}

/** A titled group of entries */
export interface HelpSection {
    readonly id: string;
    readonly title: string;
    readonly entries: readonly HelpEntry[];
}

/**
 * One key to press
 * @param name - Key name, e.g. "F"
 * @param index - Its place in the combination: the keys after the first get a "+"
 * @returns The key in a <kbd>
 */
function key(name: string, index: number): TemplateResult {
    return html`${index > 0 ? '+' : ''}<kbd>${name}</kbd>`;
}

/**
 * Keys to press together
 * @param names - Key names, e.g. "Ctrl", "F"
 * @returns The keys joined by "+"
 */
function keys(...names: readonly string[]): TemplateResult {
    return html`<span class="help-keys">${names.map((name, index) => key(name, index))}</span>`;
}

/**
 * A column header, as the table shows it
 * @param label - Header text
 * @returns The header label
 */
function column(label: string): TemplateResult {
    return html`<span class="help-column">${label}</span>`;
}

/**
 * A row's ★ or + button, drawn as a span in a box the size of its cell, which it fills
 * @param classes - The button's classes besides `col`
 * @param glyph - Its glyph
 * @param quantity - How many are in the cart, shown instead of the glyph
 * @returns The cell
 */
function rowButton(classes: string, glyph: string, quantity?: number): TemplateResult {
    return html`<span class="help-cell"><span class="col ${classes}" data-qty=${quantity === undefined ? nothing : String(quantity)}><span class="row-glyph">${glyph}</span></span></span>`;
}

const DEALS_FILTER = TRADE_FILTERS.find(spec => spec.key === 'dealsOnly');
const FILTER_SHORTCUTS = TRADE_FILTERS.map(spec => spec.label).join(', ');

const COLUMNS: HelpSection = {
    id: 'columns',
    title: 'Columns',
    entries: [
        { sample: html`${column('#')} ${column('Item')}`, name: 'Amount and item', text: 'What you get per trade' },
        { sample: html`${column('#')} ${column('Cost')}`, name: 'Amount and cost', text: 'What you pay per trade' },
        {
            sample: column('Deal'),
            text: `The price against the median of other shops selling the item for the same currency. When another currency is at least ×${PRICE_GRAPH.MIN_SWITCH_GAP} cheaper for it, against that one. Hover a % for details.`,
        },
        { sample: column('Stock'), text: 'How many are left to buy' },
        { sample: column('Dist'), text: 'Overworld blocks from 0, 0. Nether coordinates count ×8.' },
        { sample: html`↑${column('Deal')}`, name: 'Sort arrow', text: 'Click a header to sort, click it again to reverse, once more to stop. The table starts with the best deals first.' },
    ],
};

const DEAL: HelpSection = {
    id: 'deal',
    title: 'Deal %',
    entries: [
        { sample: html`<span class="col dev good-deal">−20%</span>`, name: 'Green minus 20%', text: 'Cheaper than usual: a deal' },
        { sample: html`<span class="col dev bad-deal">+35%</span>`, name: 'Orange plus 35%', text: 'Dearer than usual' },
        {
            sample: html`<span class="col dev good-deal deal-estimate">≈−40%</span>`, name: 'Approximately minus 40%',
            text: 'Estimate: few shops, so it also goes through related markets and other currencies. Never counts as a deal.',
        },
        { sample: html`<span class="col dev no-data">—</span>`, name: 'Dash', text: 'Too few independent shops to judge' },
    ],
};

const SYMBOLS: HelpSection = {
    id: 'symbols',
    title: 'Symbols',
    entries: [
        {
            sample: html`<span class="col stock no-stock" data-full>12</span>`, name: 'Orange struck-through stock',
            text: 'Chest full: the shop can\'t take your payment. Not counted in prices.',
        },
        { sample: html`<span class="col stock in-stock">∞</span>`, name: 'Infinity', text: 'Admin shop: unlimited stock' },
        { sample: html`<span class="info-icon">${icon('info')}</span>`, name: 'Info icon', text: 'View details: lore, enchantments, price history' },
        {
            sample: html`<span class="trend-icon trend-down">▼12%</span> <span class="trend-icon trend-up">▲3%</span>`, name: 'Down and up arrows',
            text: 'The cheapest price fell or rose in the last hour. Click for its history.',
        },
        { sample: html`<span class="help-new-row">Item</span>`, name: 'Tinted row', text: 'New in the last 24 hours' },
        {
            sample: html`${rowButton('favorite-star', '★')}${rowButton('favorite-star active', '★')}`,
            name: 'Star', text: 'Watch the item: an alert when its price drops. Lit: watched.',
        },
        {
            sample: html`${rowButton('add-to-cart-btn', '+')}${rowButton('add-to-cart-btn in-cart', '+', 2)}`,
            name: 'Plus', text: 'Add to the cart (2: in it twice). Right-click removes one.',
        },
        {
            sample: html`<span class="help-icon">★</span> <span class="help-icon">${icon('cart')}</span>`, name: 'Star and cart in the header',
            text: 'In the header: show only watched items or the cart',
        },
    ],
};

const ROWS: HelpSection = {
    id: 'rows',
    title: 'Rows',
    entries: [
        { sample: 'Click', text: 'Show the shop on the map' },
        {
            sample: 'Right-click', name: 'Right-click or long press',
            text: 'Copy the location, a chat message or an advert; open the wiki; find shops buying or selling an item. Long press on a phone.',
        },
        { sample: html`${keys('Ctrl')}-click`, name: 'Control click or Shift click', text: 'Select several rows (Shift: a range); the menu then acts on all' },
    ],
};

const SEARCH: HelpSection = {
    id: 'search',
    title: 'Search',
    entries: [
        { sample: 'Buying', text: 'What you want. Words in any order; also finds shulker box contents.' },
        { sample: 'Paying', text: 'What you pay with' },
        { sample: html`<code>"emerald"</code>`, name: 'Quoted emerald', text: 'In double quotes: that exact item name only' },
        { sample: html`<span class="help-icon">${icon('swap')}</span>`, name: 'Swap button', text: 'Swap Buying and Paying' },
        {
            sample: 'Menu', name: 'Search menu',
            text: `Click a field: filters (${DEALS_FILTER?.label ?? 'Deals'}, Best per item, …), categories, and browse by biome or shop`,
        },
    ],
};

const KEYS: HelpSection = {
    id: 'keys',
    title: 'Keys',
    entries: [
        { sample: html`${keys('/')} ${keys('Ctrl', 'F')}`, name: 'Slash, or Control F', text: 'Go to the search' },
        { sample: keys('Alt', '↓'), name: 'Alt Down', text: 'Open the search menu' },
        { sample: keys('Alt', '1…4'), name: 'Alt 1 to 4', text: `Filters: ${FILTER_SHORTCUTS}` },
        { sample: keys('Ctrl', 'Shift', 'X'), name: 'Control Shift X', text: 'Swap Buying and Paying' },
        { sample: html`${keys('↓')} ${keys('↑')}`, name: 'Down, Up', text: 'Into the results, and from row to row' },
        { sample: keys('Enter'), text: 'Shop on the map' },
        { sample: keys('+'), name: 'Plus', text: 'Add the row to the cart' },
        { sample: keys('Shift', 'F10'), name: 'Shift F10', text: 'Row menu (or the Menu key)' },
        { sample: keys('Esc'), name: 'Escape', text: 'Back to the search; clears it; closes a dialog' },
        { sample: keys('?'), name: 'Question mark', text: 'This help' },
    ],
};

/** The sections of the help dialog, in order */
export const HELP_SECTIONS: readonly HelpSection[] = [COLUMNS, DEAL, SYMBOLS, ROWS, SEARCH, KEYS];
