import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { ItemSchema } from './types.js';

describe('ItemSchema', () => {
    test('gives an item without a name an empty one and keeps its other fields', () => {
        const result = v.safeParse(ItemSchema, { type: 'DIAMOND', amount: 2, lore: ['Shiny'] });
        expect(result.output).toEqual({ type: 'DIAMOND', name: '', amount: 2, lore: ['Shiny'] });
    });

    test('rejects an item without a type or amount', () => {
        expect(v.safeParse(ItemSchema, { name: 'Diamond', amount: 1 }).success).toBe(false);
        expect(v.safeParse(ItemSchema, { type: 'DIAMOND' }).success).toBe(false);
    });
});
