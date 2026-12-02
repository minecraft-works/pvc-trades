import { describe, expect, test } from 'vitest';

import { describePriceChange, priceChangePillLabel, priceChangeShortLabel } from './price-change.js';

describe('price change labels', () => {
    test('name the direction and window as the pill, the menu row and in words', () => {
        expect(priceChangePillLabel({ direction: 'down', window: '24h' })).toBe('Price ▼ 24 h');
        expect(priceChangeShortLabel({ direction: 'up', window: '7d' })).toBe('▲ 7 d');
        expect(describePriceChange({ direction: 'up', window: '1h' })).toBe('Price rose in the last hour');
    });
});
