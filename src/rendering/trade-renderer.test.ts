import { describe, expect, test } from 'vitest';

import { plainItem } from '../test-fixtures.js';
import { getCostDisplayInfo } from './trade-renderer.js';

describe('getCostDisplayInfo', () => {
    test('keeps the first amount in its column and pairs later amounts with their names', () => {
        expect(getCostDisplayInfo({
            item1: plainItem('GOLD_INGOT', 2),
            item2: plainItem('IRON_INGOT', 6),
        })).toEqual({
            costAmt: '2',
            costName: 'Gold ingot + 6 Iron ingot',
            costTitle: '2× Gold ingot + 6× Iron ingot',
        });
    });

    test('keeps the existing display for a single-item cost', () => {
        expect(getCostDisplayInfo({
            item1: plainItem('EMERALD', 3),
        })).toEqual({
            costAmt: '3',
            costName: 'Emerald',
            costTitle: '3× Emerald',
        });
    });
});
