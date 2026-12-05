/**
 * Watchlist links (ADR-031): the pure codec between watched item names and the
 * text after `#watch=` in a URL. The names are the text, percent-encoded and
 * joined by commas (`#watch=elytra,totem%20of%20undying`), so a link reads
 * like what it shows. A link is external data: the number and length of names
 * are limited, and an invalid link is an empty list.
 *
 * @module favorites/watchlist-link
 */

/** The URL fragment a shared watchlist travels in; app/share-setup.ts writes it out */
export const WATCHLIST_FRAGMENT_PREFIX = '#watch=';

/** Most items in one shared watchlist */
const MAX_NAMES = 60;

/** Longest item name a link may carry */
const MAX_NAME_CHARS = 80;

/** Longest text after the prefix, so links stay well under 8 kB */
const MAX_ENCODED_CHARS = 3000;

/**
 * The text after `#watch=` for some watched items
 * @param names - Item names
 * @returns The text, or undefined when there are no names or they do not fit a link
 */
export function buildWatchlistFragment(names: readonly string[]): string | undefined {
    const distinct = [...new Set(names.map(name => name.trim().toLowerCase()).filter(name => name !== ''))];
    if (distinct.length === 0 || distinct.length > MAX_NAMES || distinct.some(name => name.length > MAX_NAME_CHARS)) { return undefined; }
    const text = distinct.map(name => encodeURIComponent(name)).join(',');
    return text.length <= MAX_ENCODED_CHARS ? text : undefined;
}

/**
 * Read the text after `#watch=`. Never throws.
 * @param text - The link's text
 * @returns The item names, lower case and without doubles; empty when the link is invalid
 */
export function parseWatchlistFragment(text: string): readonly string[] {
    if (text.length > MAX_ENCODED_CHARS) { return []; }
    const names = new Set<string>();
    for (const part of text.split(',')) {
        let name: string;
        try {
            name = decodeURIComponent(part).trim().toLowerCase();
        } catch {
            return [];
        }
        if (name.length > MAX_NAME_CHARS) { return []; }
        if (name !== '') { names.add(name); }
    }
    return names.size <= MAX_NAMES ? [...names] : [];
}
