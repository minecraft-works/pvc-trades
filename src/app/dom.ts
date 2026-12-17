/**
 * DOM lookups shared by the app setup modules.
 *
 * @module app/dom
 */

export const CLEAR_SEARCH_WANT_ID = 'clear-search-want';
export const CLEAR_SEARCH_GIVE_ID = 'clear-search-give';
export const BULK_SEARCH_WANT_ID = 'bulk-search-want';
export const BULK_SEARCH_GIVE_ID = 'bulk-search-give';
export const SEARCH_WANT_ID = 'searchWant';
export const SEARCH_GIVE_ID = 'searchGive';

/**
 * Get an element by id
 * @param id - Element id (without #)
 * @returns The element
 * @throws {Error} When the page has no such element
 */
export function getElement<T extends HTMLElement = HTMLElement>(id: string): T {
    const element = document.querySelector<T>(`#${id}`);
    if (!element) { throw new Error(`Element #${id} not found`); }
    return element;
}

/**
 * Trimmed, lower-case value of an input
 * @param id - Input id (without #)
 * @returns The normalised value
 */
export function getInputValue(id: string): string {
    return getElement<HTMLInputElement>(id).value.trim().toLowerCase();
}

/**
 * The Buying and Paying fields as typed: what a view other than the trades shows of the search (ADR-058)
 * @returns Their text
 */
export function readSearchFields(): { readonly buy: string; readonly pay: string } {
    return { buy: getElement<HTMLInputElement>(SEARCH_WANT_ID).value, pay: getElement<HTMLInputElement>(SEARCH_GIVE_ID).value };
}

/**
 * Focus a search field and select its text, so typing replaces the old query
 * @param input - Search field to focus
 */
export function focusSearchField(input: HTMLInputElement): void {
    input.focus();
    input.select();
}
