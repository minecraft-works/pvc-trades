/**
 * Pure: does a Buying or Paying query find an item by its enchantments, and
 * which of them does it name (the trade table shows those in full,
 * highlighted). The filter and the highlight use the same decision.
 *
 * A query is read word by word. A run of words that is part of one of the
 * item's enchantment names names those enchantments ("protection" also names
 * Fire Protection; "fire prot" only Fire Protection). A level right after it
 * ("unbreaking 3", "unbreaking iii") must be the exact level of one
 * enchantment whose name starts with those words. Other words must be part
 * of the item's own text ("elytra mending").
 *
 * @module search/enchant-match
 */

import type { TradeEnchantment } from '../types.js';

const ROMAN_LEVELS: readonly string[] = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
const DIGITS: Readonly<RegExp> = /^\d+$/;

interface QueryWord {
    /** Lowercase word as typed */
    readonly text: string;
    /** The level the word states (digits or a Roman numeral up to X), undefined for other words */
    readonly level: number | undefined;
}

/** A query split into words once, for matching many items */
interface PreparedWords {
    readonly words: readonly QueryWord[];
    /** `phrases[start][end]`: the words from start to end, joined without spaces */
    readonly phrases: readonly (readonly string[])[];
    /** `stops[start]`: where the run of name words from start ends (the next level word, or the end) */
    readonly stops: readonly number[];
}

/** What a run of words at one position named */
interface PhraseMatch {
    /** Words used, the level included */
    readonly length: number;
    /** Enchantments it names; empty when the level matches none of them */
    readonly found: readonly TradeEnchantment[];
}

/**
 * The level a word states
 * @param word - Lowercase word
 * @returns Level, undefined when the word is no level
 */
function parseLevel(word: string): number | undefined {
    if (DIGITS.test(word)) { return Number(word); }
    const index = ROMAN_LEVELS.indexOf(word);
    return index === -1 ? undefined : index + 1;
}

/**
 * The longest run of name words from `start` that is part of an enchantment
 * name, with the level after it when there is one
 * @param query - Prepared query words
 * @param start - Position of the run's first word
 * @param enchantments - The item's enchantments
 * @returns What the run named, undefined when no run there is part of a name
 */
function matchPhrase(query: PreparedWords, start: number, enchantments: readonly TradeEnchantment[]): PhraseMatch | undefined {
    for (let end = query.stops[start] ?? start; end > start; end--) {
        const phrase = query.phrases[start]?.[end] ?? '';
        if (enchantments.some(enchantment => enchantment.searchName.includes(phrase))) {
            const level = query.words[end]?.level;
            if (level === undefined) {
                return { length: end - start, found: enchantments.filter(enchantment => enchantment.searchName.includes(phrase)) };
            }
            const found = enchantments.filter(enchantment => enchantment.level === level && enchantment.searchName.startsWith(phrase));
            return { length: end - start + 1, found };
        }
    }
    return undefined;
}

/**
 * Match the query words from `start` on against an item
 * @param query - Prepared query words
 * @param start - First word to match
 * @param item - The item's enchantments and its lowercase text
 * @param item.enchantments - Its enchantments
 * @param item.text - Its lowercase name text
 * @returns The enchantments the words named, undefined when a word matches neither
 */
function matchWords(
    query: PreparedWords,
    start: number,
    item: { readonly enchantments: readonly TradeEnchantment[]; readonly text: string }
): readonly TradeEnchantment[] | undefined {
    const word = query.words[start];
    if (!word) { return []; }
    const phrase = matchPhrase(query, start, item.enchantments);
    if (phrase?.found.length === 0) { return undefined; }
    if (!phrase && !item.text.includes(word.text)) { return undefined; }
    const rest = matchWords(query, start + (phrase?.length ?? 1), item);
    return rest && [...(phrase?.found ?? []), ...rest];
}

/**
 * Prepare a query for matching items by their enchantments: the query is
 * split into words once, not for every item.
 *
 * @param query - Search query (not an exact, quoted one)
 * @returns Function giving the identifiers of the enchantments the query
 *          names (empty when it only names the item), or undefined when the
 *          item does not match
 *
 * @example
 * const find = createEnchantmentMatcher('elytra mending');
 * find(elytra.enchantments, 'elytra')       // ['mending']
 * createEnchantmentMatcher('unbreaking 2')(elytra.enchantments, 'elytra') // undefined: it has Unbreaking III
 */
export function createEnchantmentMatcher(query: string): (enchantments: readonly TradeEnchantment[], itemText: string) => readonly string[] | undefined {
    const words: readonly QueryWord[] = query.replaceAll('_', ' ').toLowerCase().split(/\s+/).filter(Boolean)
        .map(text => ({ text, level: parseLevel(text) }));
    const prepared: PreparedWords = {
        words,
        phrases: words.map((_word, start) => Array.from({ length: words.length + 1 }, (_unused, end) => words.slice(start, end).map(word => word.text).join(''))),
        stops: words.map((_word, start) => {
            const nextLevel = words.findIndex((word, index) => index >= start && word.level !== undefined);
            return nextLevel === -1 ? words.length : nextLevel;
        }),
    };
    return (enchantments, itemText) => {
        const found = matchWords(prepared, 0, { enchantments, text: itemText });
        return found && [...new Set(found.map(enchantment => enchantment.id))];
    };
}
