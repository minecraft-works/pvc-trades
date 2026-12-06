/**
 * Pure text matching for search: flexible query matching, search regexes
 * and highlight segments.
 *
 * @module search/text-match
 */

const normalizeCache = new Map<string, string>();

function normalizeLower(s: string): string {
    const cached = normalizeCache.get(s);
    if (cached !== undefined) { return cached; }
    const result = s.replaceAll('_', ' ').replaceAll(' ', '').toLowerCase();
    normalizeCache.set(s, result);
    return result;
}

/**
 * Check if text matches a search query with flexible matching.
 * Handles underscores, spaces, and word-order variations (case-insensitive).
 * 
 * @param text - The text to search in
 * @param query - The search query
 * @returns true if text matches query
 * 
 * @example
 * matchesQuery('Diamond Pickaxe', 'diamond')     // true
 * matchesQuery('cooked_beef', 'cookedbeef')      // true
 * matchesQuery('Golden Apple', 'apple golden')  // true
 */
export function matchesQuery(text: string, query: string): boolean {
    return createQueryMatcher(query)(text);
}

/**
 * Prepare a query for matching many texts: the query is normalised and split
 * into words once, not for every text. Matches like {@link matchesQuery}.
 *
 * @param query - The search query
 * @returns Function that tells whether a text matches the query
 *
 * @example
 * const matches = createQueryMatcher('apple golden');
 * trades.filter(trade => matches(trade.resultText));
 */
export function createQueryMatcher(query: string): (text: string) => boolean {
    const queryNorm = normalizeLower(query);
    const words = query.replaceAll('_', ' ').split(/\s+/).filter(Boolean).map(word => word.toLowerCase());
    return (text) => {
        if (normalizeLower(text).includes(queryNorm)) { return true; }
        const textLower = text.toLowerCase();
        return words.every(word => textLower.includes(word));
    };
}

/**
 * Create a flexible regex from a search pattern.
 * Supports wildcards (*) and flexible spacing (underscores, spaces, no separator).
 * 
 * @param pattern - Search pattern with optional wildcards
 * @returns RegExp for matching
 * 
 * @example
 * getRegex('diamond*').test('Diamond Pickaxe')  // true
 * getRegex('cooked').test('cooked_beef')        // true
 * getRegex('[test]').test('[test]')             // true (special chars escaped)
 */
export function getRegex(pattern: string): Readonly<RegExp> {
    const withPlaceholder = pattern.replaceAll('*', '\u0000');
    const escaped = withPlaceholder.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`);
    // Split preserving escape sequences (e.g., \[ stays together as one unit)
    const tokens = splitPreservingEscapes(escaped);
    const flexible = tokens.join('[_ ]*');
    return new RegExp(flexible.replaceAll('\u0000', '.*'), 'i');
}

/**
 * Split string into tokens, keeping backslash escape sequences together.
 * Used by getRegex to ensure escaped characters aren't separated.
 * 
 * @param string_ - String to split
 * @returns Array of tokens (single chars or escape sequences)
 */
function splitPreservingEscapes(string_: string): readonly string[] {
    const result: string[] = [];
    let index = 0;
    while (index < string_.length) {
        if (string_[index] === '\\' && index + 1 < string_.length) {
            // Keep escape sequence together
            result.push(string_.slice(index, index + 2));
            index += 2;
        } else {
            result.push(string_.slice(index, index + 1));
            index += 1;
        }
    }
    return result;
}

/** A piece of text, flagged when it matched the search */
export interface HighlightSegment {
    readonly text: string;
    readonly match: boolean;
}

/**
 * Split text into plain and matching segments for search highlighting
 * (the renderer wraps matches in <mark>). Empty segments are left out.
 * Highlights only the first match unless the regex has the global flag.
 * 
 * @param text - Text to highlight in
 * @param regex - Pattern to match and highlight
 * @returns Segments that together spell out `text`
 * 
 * @example
 * highlightSegments('Diamond Pickaxe', /diamond/i)
 * // [{ text: 'Diamond', match: true }, { text: ' Pickaxe', match: false }]
 */
export function highlightSegments(text: string, regex: Readonly<RegExp>): readonly HighlightSegment[] {
    const matcher = new RegExp(regex.source, regex.global ? regex.flags : `${regex.flags}g`);
    const segments: HighlightSegment[] = [];
    let lastIndex = 0;
    for (const match of text.matchAll(matcher)) {
        if (match[0] !== '') {
            if (match.index > lastIndex) { segments.push({ text: text.slice(lastIndex, match.index), match: false }); }
            segments.push({ text: match[0], match: true });
            lastIndex = match.index + match[0].length;
            if (!regex.global) { break; }
        }
    }
    if (lastIndex < text.length) { segments.push({ text: text.slice(lastIndex), match: false }); }
    return segments;
}
