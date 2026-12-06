/**
 * Pure parsing of exclusions in a search field: a term written with a
 * leading "-" (`-map`, `-"map art"`) leaves out the trades it matches.
 *
 * @module search/exclusion
 */

/** A search field's text, split into what to find and what to leave out */
export interface SplitQuery {
    /** The terms to find, joined by single spaces; empty matches everything */
    readonly include: string;
    /** The excluded terms without their "-": a quoted one ("map art") keeps its quotes, so it matches whole names */
    readonly exclude: readonly string[];
}

/** A word, or a quoted phrase (possibly still being typed), each with an optional leading "-" */
const TOKEN: Readonly<RegExp> = /-?"[^"]*"?|\S+/g;

/**
 * Split a search into the terms to find and the terms to leave out. A lone
 * "-" (an exclusion still being typed) is ignored, and a "-" inside a word
 * (`x-ray`) is part of it.
 *
 * @param query - Text of a search field
 * @returns Included and excluded terms
 *
 * @example
 * splitExclusions('sword -netherite')   // { include: 'sword', exclude: ['netherite'] }
 * splitExclusions('-"map art" -banner') // { include: '', exclude: ['"map art"', 'banner'] }
 */
export function splitExclusions(query: string): SplitQuery {
    const include: string[] = [];
    const exclude: string[] = [];
    for (const [token] of query.matchAll(TOKEN)) {
        if (!token.startsWith('-')) {
            include.push(token);
            continue;
        }
        const term = closeQuotes(token.slice(1));
        if (term.replaceAll(/["-]/g, '').trim()) { exclude.push(term); }
    }
    return { include: include.join(' '), exclude };
}

/**
 * A quoted term that is still being typed (`"map ar`) is matched as plain
 * words until its closing quote is typed
 * @param term - Excluded term without its "-"
 * @returns The term, without an unclosed opening quote
 */
function closeQuotes(term: string): string {
    const isOpen = term.startsWith('"') && (term.length === 1 || !term.endsWith('"'));
    return isOpen ? term.slice(1) : term;
}
