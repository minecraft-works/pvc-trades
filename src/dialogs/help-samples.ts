/**
 * The building blocks of the help (help-content.ts): its tabs, groups and
 * items, and the samples drawn with the app's own classes (the trade table's
 * cells, the search pills, keys), so they look and colour exactly as in the app.
 *
 * @module dialogs/help-samples
 */

import { html, nothing, type TemplateResult } from 'lit-html';

/** One thing the help explains: a symbol, control, search or key, and what it means */
export interface HelpItem {
    /** The symbol, drawn as it appears in the app */
    readonly sample: TemplateResult | string;
    /** Read by screen readers instead of the sample, for samples that are icons, colours or symbols */
    readonly name?: string;
    /** What it means, in a few words */
    readonly caption: string;
    /** The longer story: a tooltip, and read by screen readers after the caption */
    readonly more?: string;
    /** In the sample row: the column header above the cell */
    readonly heading?: string;
    /** A number (a Deal %, a stock, a distance): aligned to the end of the sample column, like in the table */
    readonly numeric?: boolean;
}

/**
 * How a group is drawn: `row` the annotated sample row, `chips` a grid of
 * sample and caption, `actions` a single line ("Click: map · Right-click: menu")
 */
export type HelpLayout = 'row' | 'chips' | 'actions';

/** A group of items in a tab */
export interface HelpGroup {
    /** Its heading; without one it goes on from the group before */
    readonly title?: string;
    readonly layout: HelpLayout;
    readonly items: readonly HelpItem[];
}

/** A tab of the help */
export interface HelpTab {
    readonly id: string;
    readonly label: string;
    readonly groups: readonly HelpGroup[];
    /** One short line at the bottom, e.g. where to find more */
    readonly note?: string;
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
 * @returns The keys, each in a <kbd>, joined by "+"
 */
export function keys(...names: readonly string[]): TemplateResult {
    return html`<span class="help-keys">${names.map((name, index) => key(name, index))}</span>`;
}

/**
 * Key combinations that do the same, side by side
 * @param combos - Each a list of keys to press together
 * @returns The combinations
 */
export function anyOf(...combos: readonly (readonly string[])[]): TemplateResult {
    return html`${combos.map(combo => keys(...combo))}`;
}

/**
 * A cell of the trade table
 * @param classes - Its classes besides `col`, e.g. "dev good-deal"
 * @param content - What it shows
 * @param full - A full chest's stock (struck through)
 * @returns The cell
 */
export function cell(classes: string, content: TemplateResult | string, full = false): TemplateResult {
    return html`<span class="col ${classes}" ?data-full=${full}>${content}</span>`;
}

/**
 * A row's ★ or + button, drawn as a span the size of its cell
 * @param classes - The button's classes besides `col`
 * @param glyph - Its glyph
 * @param quantity - How many are in the cart, shown instead of the glyph
 * @returns The button
 */
export function rowButton(classes: string, glyph: string, quantity?: number): TemplateResult {
    return html`<span class="help-button-cell"><span class="col ${classes}" data-qty=${quantity === undefined ? nothing : String(quantity)}><span class="row-glyph">${glyph}</span></span></span>`;
}

/**
 * The muted word before a pill's label
 * @param prefix - The word, if any
 * @returns The word, or nothing
 */
function pillPrefix(prefix: string | undefined): TemplateResult | typeof nothing {
    return prefix === undefined ? nothing : html`<span class="scope-pill-prefix">${prefix}</span> `;
}

/**
 * A search pill, as under the search fields (without its ✕)
 * @param tone - Its colour: `what` a category, `who` a shop or place, `how` a filter
 * @param prefix - Muted word before the label, e.g. "not"
 * @param label - The label
 * @returns The pill
 */
export function pill(tone: 'what' | 'who' | 'how', prefix: string | undefined, label: string): TemplateResult {
    return html`<span class="scope-pill scope-pill--${tone}"><span class="scope-pill-body">${pillPrefix(prefix)}<span class="scope-pill-label">${label}</span></span></span>`;
}

/**
 * Text typed into a search field
 * @param text - The text
 * @returns The text in a field-like box
 */
export function typed(text: string): TemplateResult {
    return html`<code class="help-typed">${text}</code>`;
}

/** The › of a menu entry that opens a list */
const SUBMENU_ARROW = html`<span class="help-menu-arrow">›</span>`;

/**
 * An entry of a field menu
 * @param label - Its label
 * @param submenu - Whether it opens a list (drawn with a ›)
 * @returns The entry
 */
export function menuEntry(label: string, submenu = false): TemplateResult {
    return html`<span class="help-menu-entry">${label}${submenu ? SUBMENU_ARROW : nothing}</span>`;
}

/**
 * A muted icon or glyph, as on the app's buttons
 * @param content - Icon or glyph
 * @returns The icon
 */
export function muted(content: TemplateResult | string): TemplateResult {
    return html`<span class="help-icon">${content}</span>`;
}
