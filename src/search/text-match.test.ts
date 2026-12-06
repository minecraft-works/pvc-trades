/**
 * Unit tests for search/text-match.ts
 */

import { describe, expect, test } from 'vitest';

import { createQueryMatcher, getRegex, highlightSegments, matchesQuery } from './text-match.js';

const EMERALD_LOWER = 'emerald';
const DIAMOND_LOWER = 'diamond';
const COOKED_BEEF = 'cooked beef';
const COOKED_BEEF_TITLE = 'Cooked beef';
const COOKED_BEEF_NO_SPACE = 'cookedbeef';
const DIAMOND_BLOCK = 'diamond block';
const COOKED_WILDCARD = 'cooked*';

describe('matchesQuery', () => {
    test('exact match', () => {
        expect(matchesQuery(DIAMOND_LOWER, DIAMOND_LOWER)).toBe(true);
    });

    test('partial match', () => {
        expect(matchesQuery(DIAMOND_BLOCK, DIAMOND_LOWER)).toBe(true);
    });

    test('no-space query matches spaced text', () => {
        expect(matchesQuery('vote diamond', 'votediamond')).toBe(true);
    });

    test('words in any order', () => {
        expect(matchesQuery('vote diamond', 'diamond vote')).toBe(true);
    });

    test('no match returns false', () => {
        expect(matchesQuery(DIAMOND_LOWER, EMERALD_LOWER)).toBe(false);
    });

    test('underscore in query matches space in text', () => {
        expect(matchesQuery(COOKED_BEEF, 'cooked_beef')).toBe(true);
    });

    test('underscore in text matches space in query', () => {
        expect(matchesQuery('cooked_beef', COOKED_BEEF)).toBe(true);
    });

    test('no separator matches text with space', () => {
        expect(matchesQuery(COOKED_BEEF, COOKED_BEEF_NO_SPACE)).toBe(true);
    });
});

describe('createQueryMatcher', () => {
    test('one matcher judges many texts like matchesQuery, ignoring case', () => {
        const matches = createQueryMatcher('Golden_Apple');
        for (const text of ['Golden Apple', 'enchanted GOLDEN apple', 'apple of gold', 'golden_apple', 'Apple']) {
            expect(matches(text)).toBe(matchesQuery(text, 'Golden_Apple'));
        }
        expect(matches('Golden Apple')).toBe(true);
        expect(matches('Apple')).toBe(false);
    });

    test('matches words in any order and an empty query matches everything', () => {
        expect(createQueryMatcher('apple golden')('Golden Apple')).toBe(true);
        expect(createQueryMatcher('')('anything')).toBe(true);
    });
});

describe('getRegex', () => {
    test('basic pattern', () => {
        const regex = getRegex(DIAMOND_LOWER);
        expect(regex.test('Diamond')).toBe(true);
        expect(regex.test(EMERALD_LOWER)).toBe(false);
    });

    test('wildcard pattern', () => {
        const regex = getRegex('dia*');
        expect(regex.test(DIAMOND_LOWER)).toBe(true);
        expect(regex.test(DIAMOND_BLOCK)).toBe(true);
    });

    test('matches text with space when query has no space', () => {
        const regex = getRegex(COOKED_BEEF_NO_SPACE);
        expect(regex.test(COOKED_BEEF_TITLE)).toBe(true);
    });

    test('matches text with underscore when query has no separator', () => {
        const regex = getRegex(COOKED_BEEF_NO_SPACE);
        expect(regex.test('cooked_beef')).toBe(true);
    });

    test('wildcard does not break flexible matching', () => {
        const regex = getRegex(COOKED_WILDCARD);
        expect(regex.test(COOKED_BEEF_TITLE)).toBe(true);
        expect(regex.test('Cooked cod')).toBe(true);
    });

    test('handles regex special chars without throwing', () => {
        // These all contain regex special characters that would throw if not escaped
        const specialPatterns = ['[test]', '(foo)', 'a+b', 'c?d', 'x.y', 'a|b', 'a{2}', '^start', 'end$', String.raw`back\slash`];
        for (const pattern of specialPatterns) {
            expect(() => getRegex(pattern)).not.toThrow();
        }
    });

    test('matches text containing special regex chars', () => {
        expect(getRegex('[Diamond]').test('[Diamond]')).toBe(true);
        expect(getRegex('foo(bar)').test('foo(bar)')).toBe(true);
        expect(getRegex('a+b').test('a+b')).toBe(true);
        expect(getRegex('item.name').test('item.name')).toBe(true);
    });

    test('special chars work with flexible spacing', () => {
        expect(getRegex('[test]').test('[_test_]')).toBe(true);
        expect(getRegex('(foo)').test('( foo )')).toBe(true);
    });

    test('special chars work with wildcards', () => {
        expect(getRegex('[*]').test('[anything]')).toBe(true);
        expect(getRegex('(*test)').test('(my test)')).toBe(true);
    });
});

describe('highlightSegments', () => {
    test('highlights matching text', () => {
        const regex = /diamond/i;
        expect(highlightSegments('Diamond block', regex)).toEqual([
            { text: 'Diamond', match: true },
            { text: ' block', match: false },
        ]);
    });

    test('keeps markup characters as plain text', () => {
        const regex = /test/i;
        expect(highlightSegments('<script>test</script>', regex)).toEqual([
            { text: '<script>', match: false },
            { text: 'test', match: true },
            { text: '</script>', match: false },
        ]);
    });

    test('matches the raw text, not HTML entities', () => {
        expect(highlightSegments('Bert & Ernie', /amp/i)).toEqual([{ text: 'Bert & Ernie', match: false }]);
        expect(highlightSegments('<<Sponsor Token>>', /lt/i)).toEqual([{ text: '<<Sponsor Token>>', match: false }]);
    });

    test('highlights special characters', () => {
        expect(highlightSegments('Bert & Ernie', /&/)).toEqual([
            { text: 'Bert ', match: false },
            { text: '&', match: true },
            { text: ' Ernie', match: false },
        ]);
    });

    test('highlights only the first match unless the regex is global', () => {
        expect(highlightSegments('ab ab', /ab/).filter(segment => segment.match)).toHaveLength(1);
        expect(highlightSegments('ab ab', /ab/g).filter(segment => segment.match)).toHaveLength(2);
    });
});
