import { beforeAll, describe, expect, test } from 'vitest';

import { blockConversionsStore } from '../stores/index.js';
import { getBlockOf, presentAmount } from './rate-presentation.js';

beforeAll(() => {
    blockConversionsStore.set({
        'diamond block': { base: 'diamond', multiplier: 9 },
        'emerald block': { base: 'emerald', multiplier: 9 },
        'quartz block': { base: 'nether quartz', multiplier: 4, reversible: false },
    });
});

describe('rate presentation', () => {
    test('shows large amounts and whole numbers of blocks in blocks', () => {
        expect(presentAmount(144, 'Emerald')).toEqual({ amount: 16, unit: 'Emerald block' });
        expect(presentAmount(18, 'Diamond')).toEqual({ amount: 2, unit: 'Diamond block' });
        expect(presentAmount(13, 'Emerald')).toEqual({ amount: 13, unit: 'Emerald' });
    });

    test('finds the block that crafts back into a currency', () => {
        expect(getBlockOf('Diamond')).toEqual({ name: 'Diamond block', multiplier: 9 });
        expect(getBlockOf('Nether quartz')).toBeUndefined();
    });
});
