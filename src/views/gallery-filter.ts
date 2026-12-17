/**
 * The gallery views' filter (ADR-058): Map Art and Collectables show items
 * that exist whether a shop trades them or not. "All seen" shows the search's
 * shops' items and every other one whose text the Buying field matches; "In
 * shops" only the shops' items. Also the segmented control's options and
 * keys, shared by the views' bars. Pure, and only for lazy code (the initial
 * bundle has views.ts).
 *
 * @module views/gallery-filter
 */

import { splitExclusions } from '../search/exclusion.js';
import { isPlainKey, type KeyPress } from './views.js';

/** Which items a gallery view shows: every one players saw, or those the search's shops trade */
export type ViewShow = 'all' | 'shops';

/** An option of a segmented control in a view's bar */
export interface SegmentOption<T extends string> {
    readonly value: T;
    readonly label: string;
    /** Its name for screen readers and its tooltip, when the label is short */
    readonly name?: string;
}

/** The gallery views' filter: the same words in each */
export const SHOW_OPTIONS: readonly SegmentOption<ViewShow>[] = [
    { value: 'all', label: 'All seen', name: 'Every one players saw' },
    { value: 'shops', label: 'In shops', name: 'Those the shops of your search trade' },
];

/** How far the arrow keys move along a segmented control */
const OPTION_STEPS: Readonly<Record<string, number | undefined>> = { ArrowLeft: -1, ArrowRight: 1 };

/**
 * The option an arrow key moves to in a segmented control, round from the
 * ends; a key with a modifier is left to the browser (Alt+← is Back)
 * @param options - The options
 * @param chosen - The index of the chosen one (-1 for none)
 * @param press - The key pressed
 * @returns The option, or undefined for another key
 */
export function stepOption<T extends string>(options: readonly SegmentOption<T>[], chosen: number, press: KeyPress): SegmentOption<T> | undefined {
    const step = OPTION_STEPS[press.key];
    if (step === undefined || options.length === 0 || !isPlainKey(press)) { return undefined; }
    return options[(chosen + step + options.length) % options.length];
}

/**
 * Whether a text has every word the Buying field asks for and none of the
 * terms it leaves out (`-word`, `-"two words"`); quotes, which mark an exact
 * name in the trades, only group words here
 * @param text - What an item is called and says (name, lore), any case
 * @param query - The Buying field, as typed
 * @returns True for a field without words
 */
export function matchesBuyingText(text: string, query: string): boolean {
    const { include, exclude } = splitExclusions(query.toLowerCase());
    const haystack = text.toLowerCase();
    const words = include.replaceAll('"', ' ').split(/\s+/u).filter(Boolean);
    const leftOut = exclude.map(term => term.replaceAll('"', '').trim()).filter(Boolean);
    return words.every(word => haystack.includes(word)) && !leftOut.some(term => haystack.includes(term));
}

/**
 * Which items a gallery view shows of the search: those the search's shops
 * trade, and with "All seen" also every other one players saw whose text the
 * Buying field matches. A Paying field asks what a shop takes, which an item
 * no shop trades can't answer, so with one only the shops' items show
 * @param show - The view's choice
 * @param search - The search fields, as typed
 * @param search.buy - The Buying field
 * @param search.pay - The Paying field
 * @returns For an item, from its text and whether the search's shops trade it: whether it shows
 *
 * @example
 * createShownCheck('all', { buy: 'signpost', pay: '' })('Pink Hub signpost', false) // true
 * createShownCheck('all', { buy: '', pay: 'diamond' })('Pink Hub signpost', false)  // false
 */
export function createShownCheck(show: ViewShow, search: { readonly buy: string; readonly pay: string }): (text: string, inShops: boolean) => boolean {
    const allSeen = show === 'all' && canShowAllSeen(search.pay);
    return (text, inShops) => inShops || (allSeen && matchesBuyingText(text, search.buy));
}

/**
 * Whether "All seen" can show more than the shops' items: not while the Paying field has text
 * @param pay - The Paying field, as typed
 * @returns True when it can
 */
export function canShowAllSeen(pay: string): boolean {
    return pay.trim() === '';
}
