/**
 * Pure: which enchantments of an item a Buying or Paying query found, so the
 * trade table can show them in full and highlighted.
 *
 * @module search/enchant-match
 */

import type { TradeEnchantment } from '../types.js';
import { createQueryMatcher } from './text-match.js';

/** A level written after an enchantment name: digits or a Roman numeral */
const LEVEL_WORD: Readonly<RegExp> = /^(?:\d+|[ivx]+)$/;

/**
 * Split a query into terms that each name an enchantment, a level staying
 * with the word before it: "elytra unbreaking 3" gives "elytra" and
 * "unbreaking 3". A level without a word before it is left out.
 *
 * @param query - Search query
 * @returns Lowercase terms
 */
function splitTerms(query: string): readonly string[] {
    const terms: string[] = [];
    for (const word of query.replaceAll('_', ' ').toLowerCase().split(/\s+/)) {
        const last = terms.length - 1;
        if (!word) { continue; }
        if (!LEVEL_WORD.test(word)) {
            terms.push(word);
        } else if (last >= 0) {
            terms[last] = `${terms[last] ?? ''} ${word}`;
        }
    }
    return terms;
}

/**
 * Prepare a query for finding the enchantments it names. The whole query is
 * tried first ("fire protection 4" finds Fire Protection IV only); when it
 * names no single enchantment, each of its terms is tried ("elytra mending
 * unbreaking 3" finds Mending and Unbreaking III).
 *
 * @param query - Search query (not an exact, quoted one)
 * @returns Function giving the identifiers of the enchantments the query found
 *
 * @example
 * const find = createEnchantmentMatcher('elytra mending');
 * find(elytra.enchantments) // ['mending'], not 'unbreaking'
 */
export function createEnchantmentMatcher(query: string): (enchantments: readonly TradeEnchantment[]) => readonly string[] {
    const whole = createQueryMatcher(query);
    const terms = splitTerms(query).map(term => createQueryMatcher(term));
    return (enchantments) => {
        if (enchantments.length === 0 || !query.trim()) { return []; }
        const found = enchantments.filter(({ text }) => whole(text));
        const matched = found.length > 0 ? found : enchantments.filter(({ text }) => terms.some(matches => matches(text)));
        return matched.map(({ id }) => id);
    };
}
