import { afterEach, describe, expect, test } from 'vitest';

import { getBlockConversionTable, setBlockConversionTable } from './block-conversion-table.js';
import { toBaseUnit } from './item-identity.js';
import { getBlockOf, presentAmount } from './rate-presentation.js';

const previous = getBlockConversionTable();

afterEach(() => {
    setBlockConversionTable(previous);
});

describe('block conversion table', () => {
    test('is what the item identity and the rate presentation use when given no conversions', () => {
        setBlockConversionTable({ 'emerald block': { base: 'emerald', multiplier: 9 } });

        expect(toBaseUnit('Emerald block', 2)).toEqual({ name: 'Emerald', amount: 18 });
        expect(getBlockOf('Emerald')).toEqual({ name: 'Emerald block', multiplier: 9 });
        expect(presentAmount(144, 'Emerald')).toEqual({ amount: 16, unit: 'Emerald block' });
    });

    test('gives way to the conversions a caller passes', () => {
        setBlockConversionTable({});
        const conversions = { 'diamond block': { base: 'diamond', multiplier: 9 } };

        expect(toBaseUnit('Diamond block', 1)).toEqual({ name: 'Diamond block', amount: 1 });
        expect(toBaseUnit('Diamond block', 1, conversions)).toEqual({ name: 'Diamond', amount: 9 });
        expect(presentAmount(18, 'Diamond', conversions)).toEqual({ amount: 2, unit: 'Diamond block' });
    });
});
