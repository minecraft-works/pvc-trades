import { describe, expect, test } from 'vitest';

import { findNamedItemLens, normalizeItemId } from './named-items.js';

describe('normalizeItemId', () => {
    test('drops the namespace, lowercases and joins words with underscores', () => {
        expect(normalizeItemId('minecraft:HOPPER')).toBe('hopper');
        expect(normalizeItemId(' Redstone  torch ')).toBe('redstone_torch');
    });
});

describe('findNamedItemLens', () => {
    test('matches on type and name together', () => {
        expect(findNamedItemLens('BB Coin', 'end_crystal')).toBe('community');
        expect(findNamedItemLens('BB Coin', 'dirt')).toBeUndefined();
        expect(findNamedItemLens('Vote Diamond', 'diamond')).toBe('currency');
        expect(findNamedItemLens('Chunk Protection Block', 'copper_ore')).toBe('claims');
    });

    test('reads the name without colour codes, case or underscores', () => {
        const section = '\u00A7';
        const coloured = `${section}a${section}oBank${section}e${section}o-${section}a${section}oO'${section}e${section}o-${section}a${section}oNote`;
        expect(findNamedItemLens(coloured, 'paper')).toBe('currency');
        expect(findNamedItemLens('EVENT_COIN', 'sunflower')).toBe('currency');
    });

    test('matches any type for a shulker content key, which has none', () => {
        expect(findNamedItemLens('llamacoin', undefined)).toBe('community');
    });

    test('anchored names must match in full; an empty name is no named item', () => {
        expect(findNamedItemLens('Lux', 'light')).toBe('currency');
        expect(findNamedItemLens('Luxury', 'light')).toBeUndefined();
        expect(findNamedItemLens('\u00A7r ', 'light')).toBeUndefined();
    });
});
