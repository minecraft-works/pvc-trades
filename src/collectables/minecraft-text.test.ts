import { describe, expect, test } from 'vitest';

import { LORE_STYLE, parseFormatted, plainText } from './minecraft-text.js';

describe('parseFormatted', () => {
    test('a colour starts afresh, a style code adds to it', () => {
        expect(parseFormatted('§6§lNerchius §e§nPoop')).toEqual([
            { text: 'Nerchius ', color: '#FFAA00', bold: true },
            { text: 'Poop', color: '#FFFF55', underlined: true },
        ]);
    });

    test('obfuscated letters in the middle of a word, as on Nerchius Poop', () => {
        expect(parseFormatted('§5Pray to N§5§ke§5rchius', LORE_STYLE)).toEqual([
            { text: 'Pray to N', color: '#AA00AA' },
            { text: 'e', color: '#AA00AA', obfuscated: true },
            { text: 'rchius', color: '#AA00AA' },
        ]);
    });

    test('lore without codes keeps the lore style, and §r returns to it', () => {
        expect(parseFormatted('Thank you §lfor§r voting', LORE_STYLE)).toEqual([
            { text: 'Thank you ', color: '#AA00AA', italic: true },
            { text: 'for', color: '#AA00AA', italic: true, bold: true },
            { text: ' voting', color: '#AA00AA', italic: true },
        ]);
    });

    test('a Spigot hex colour, upper or lower case codes', () => {
        expect(parseFormatted('§x§f§f§8§8§0§0Orange§Ag')).toEqual([{ text: 'Orange', color: '#FF8800' }, { text: 'g', color: '#55FF55' }]);
    });

    test('unknown codes and a lone § at the end are dropped', () => {
        expect(plainText(parseFormatted('a§zb§'))).toBe('ab');
        expect(parseFormatted('')).toEqual([]);
    });
});
