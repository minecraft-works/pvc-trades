/**
 * The building blocks of the help (help-content.ts): its tabs, groups and
 * items, and the samples drawn with the app's own classes (the trade table's
 * cells, the search pills, keys), so they look and colour exactly as in the app.
 *
 * @module dialogs/help-samples
 */

import { html, nothing, type TemplateResult } from 'lit-html';

/** Words that differ by pointer: what a mouse does, and what a finger does on a touch screen */
export interface ByPointer {
    readonly mouse: string;
    readonly touch: string;
}

/** Text that reads the same for every pointer, or differs by pointer */
export type HelpText = string | ByPointer;

/** One thing the help explains: a symbol, control, search or key, and what it means */
export interface HelpItem {
    /** The symbol, drawn as it appears in the app */
    readonly sample: TemplateResult | HelpText;
    /** Read by screen readers instead of the sample, for samples that are icons, colours or symbols */
    readonly name?: string;
    /** What it means, in a few words */
    readonly caption: string;
    /** The longer story: shown under the row when it is tapped, and (the mouse's words) its tooltip */
    readonly more?: HelpText;
    /** In the sample row: the column header, a muted line under the caption */
    readonly heading?: string;
    /** Only a mouse or keyboard can do it (Ctrl-click): left out on a touch screen */
    readonly mouseOnly?: boolean;
}

/** A group of items in a tab: a heading over a list of rows */
export interface HelpGroup {
    readonly title: HelpText;
    readonly items: readonly HelpItem[];
    /**
     * `row`: its items are the columns of a trade row. On a desktop it is drawn as that row, across the panel, with
     * the table's column headers over it and each caption under its cell; on a touch screen as a list like the rest
     */
    readonly layout?: 'row';
}

/** A tab of the help */
export interface HelpTab {
    readonly id: string;
    readonly label: string;
    /** Its groups in two columns on a wide screen, one after the other on a phone */
    readonly columns: readonly (readonly HelpGroup[])[];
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

/**
 * Whether a sample or text differs by pointer
 * @param value - Sample or text
 * @returns Whether it has mouse and touch words
 */
export function isByPointer(value: TemplateResult | HelpText): value is ByPointer {
    return typeof value === 'object' && 'mouse' in value;
}

/**
 * Text for the pointer in hand: with a mouse the mouse's words, on a touch screen (pointer: coarse) the finger's
 * @param text - Help text
 * @returns The text, or both in spans that CSS shows by pointer
 */
export function pointerText(text: HelpText): TemplateResult | string {
    return isByPointer(text) ? html`<span class="help-mouse">${text.mouse}</span><span class="help-touch">${text.touch}</span>` : text;
}

/**
 * The mouse's words, for a tooltip (a touch screen shows none)
 * @param text - Help text
 * @returns The text
 */
export function mouseText(text: HelpText): string {
    return isByPointer(text) ? text.mouse : text;
}