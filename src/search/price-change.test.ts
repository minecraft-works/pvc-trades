import { describe, expect, test } from 'vitest';

import { describeNoPriceChanges, describePriceChange, explainNoPriceChanges, priceChangePillLabel, priceChangeShortLabel } from './price-change.js';

describe('price change labels', () => {
    test('name the direction and window as the pill, the menu row and in words', () => {
        expect(priceChangePillLabel({ direction: 'down', window: '24h' })).toBe('Cheapest ▼ 24 h');
        expect(priceChangeShortLabel({ direction: 'up', window: '7d' })).toBe('▲ 7 d');
        expect(describePriceChange({ direction: 'up', window: '1h' })).toBe('Cheapest price rose in the last hour');
    });
});

describe('explainNoPriceChanges', () => {
    test('says the trends are loading until the history Worker answered, then that the window has none', () => {
        expect(explainNoPriceChanges({ pending: true, hasWindow: false })).toBe('loading');
        expect(explainNoPriceChanges({ pending: false, hasWindow: false })).toBe('no-data');
        expect(explainNoPriceChanges({ pending: false, hasWindow: true })).toBeUndefined();
    });

    test('says when the history is too young for the window, and that nothing moved when it is old enough', () => {
        expect(explainNoPriceChanges({ pending: false, hasWindow: false, availableFrom: 1000, historyKnown: true })).toBe('not-yet');
        expect(explainNoPriceChanges({ pending: false, hasWindow: false, availableFrom: undefined, historyKnown: true })).toBe('no-moves');
        expect(explainNoPriceChanges({ pending: true, hasWindow: false, availableFrom: undefined, historyKnown: false })).toBe('loading');
    });
});

describe('describeNoPriceChanges', () => {
    test('words each reason for the window', () => {
        expect(describeNoPriceChanges('not-yet', '24h', 'from tomorrow 06:00')).toBe('24-hour price changes are available from tomorrow 06:00');
        expect(describeNoPriceChanges('not-yet', '7d', 'soon')).toBe('7-day price changes are available soon');
        expect(describeNoPriceChanges('no-moves', '24h')).toBe('No price changes in the last 24 hours');
        expect(describeNoPriceChanges('no-data', '24h')).toBe('No price changes recorded for this period yet');
        expect(describeNoPriceChanges('loading', '1h')).toBe('Loading price changes…');
    });
});
