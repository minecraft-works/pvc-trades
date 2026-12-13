/**
 * Unit tests for src/valuation/trade-input.ts
 */
import { describe, expect, test } from 'vitest';

import { createTrade, setupTestStores } from '../test-fixtures.js';
import { toValuationInput, valueItemStack } from './trade-input.js';

// Base units (blocks counted as their base) come from the block conversions store
setupTestStores();

const LORE_GUNPOWDER = '- 64x GUNPOWDER';
const DIAMOND_BLOCK_TITLE = 'Diamond Block';
const DIAMOND_TITLE = 'Diamond';

describe('toValuationInput', () => {
    test('toValuationInput maps a single-content shulker cost to its contents, in base units', () => {
        const trade = {
            ...createTrade(14, 1, DIAMOND_BLOCK_TITLE, 1),
            resultItem: { type: 'DIAMOND_BLOCK', name: '', amount: 14 },
            item1: { type: 'SHULKER_BOX', name: '', amount: 1, lore: [LORE_GUNPOWDER, LORE_GUNPOWDER] },
        };
        expect(toValuationInput(trade)).toMatchObject({
            resultName: DIAMOND_TITLE, resultAmount: 126, item1Name: 'Gunpowder', costAmount: 128,
        });
    });

    test('toValuationInput skips trades that cannot be attributed to one item', () => {
        const potionTrade = { ...createTrade(1, 5, 'Potion', 1), resultItem: { type: 'POTION', name: '', amount: 1 } };
        const mixedShulker = { ...createTrade(1, 5, 'Gunpowder', 1), resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: [LORE_GUNPOWDER, '- 10x SAND'] } };
        expect(toValuationInput(potionTrade)).toBeUndefined();
        expect(toValuationInput(mixedShulker)).toBeUndefined();
    });
});

describe('renamed items', () => {
    const fakeDiamond = { type: 'DIRT', name: DIAMOND_TITLE, amount: 3 };

    test('a renamed item is not pooled with the real item on either side of a trade', () => {
        const base = createTrade(1, 1, DIAMOND_TITLE, 1);
        const paidInFakes = toValuationInput({ ...base, resultItem: { type: 'GUNPOWDER', name: '', amount: 1 }, item1: fakeDiamond });
        const soldFake = toValuationInput({ ...base, resultItem: fakeDiamond, item1: { type: 'EMERALD', name: '', amount: 1 } });
        expect(paidInFakes).toMatchObject({ costName: 'Dirt “Diamond”', item1Name: 'Dirt “Diamond”' });
        expect(soldFake).toMatchObject({ resultName: 'Dirt “Diamond”' });
    });
});

describe('valueItemStack', () => {
    const values: Readonly<Record<string, number>> = { Diamond: 2, Gunpowder: 0.5 };
    const getValue = (name: string): number | undefined => values[name];

    test('sums the values of its components, in base units', () => {
        expect(valueItemStack({ type: 'DIAMOND_BLOCK', name: '', amount: 2 }, getValue)).toBe(36);
        expect(valueItemStack({ type: 'SHULKER_BOX', name: '', amount: 1, lore: [LORE_GUNPOWDER, '- 1x DIAMOND'] }, getValue)).toBe(34);
    });

    test('has no value when a component has none, or the item cannot be priced', () => {
        expect(valueItemStack({ type: 'SAND', name: '', amount: 1 }, getValue)).toBeUndefined();
        expect(valueItemStack({ type: 'POTION', name: '', amount: 1 }, getValue)).toBeUndefined();
    });
});
