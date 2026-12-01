import { describe, expect, test } from 'vitest';

import { diffSnapshot, indexRows } from './history-diff.js';
import type { MarketRow } from './market-summary.js';

const row = (item: string, median: number, extra: Partial<MarketRow> = {}): MarketRow =>
    ({ item, median, currency: 'diamond', min: median, offers: 3, shops: 2, ...extra });

describe('diffSnapshot', () => {
    test('writes new pairs and skips unchanged ones', () => {
        const previous = indexRows([row('elytra', 14)]);

        expect(diffSnapshot(previous, [row('elytra', 14), row('trident', 20)])).toEqual([row('trident', 20)]);
    });

    test('writes a median that moved more than epsilon, but not less', () => {
        const previous = indexRows([row('elytra', 100, { min: 90 }), row('trident', 100, { min: 90 })]);

        const changed = diffSnapshot(previous, [row('elytra', 100.4, { min: 90 }), row('trident', 100.6, { min: 90 })], 0.005);

        expect(changed.map(entry => entry.item)).toEqual(['trident']);
    });

    test('writes a changed minimum, offer count or shop count', () => {
        const previous = indexRows([row('a', 10), row('b', 10), row('c', 10)]);

        const changed = diffSnapshot(previous, [row('a', 10, { min: 9 }), row('b', 10, { offers: 4 }), row('c', 10, { shops: 3 })]);

        expect(changed.map(entry => entry.item)).toEqual(['a', 'b', 'c']);
    });

    test('marks vanished pairs once and writes them again when they return', () => {
        const vanished: MarketRow = { item: 'elytra', currency: 'diamond', median: undefined, min: undefined, offers: 0, shops: 0 };

        expect(diffSnapshot(indexRows([row('elytra', 14)]), [])).toEqual([vanished]);
        expect(diffSnapshot(indexRows([vanished]), [])).toEqual([]);
        expect(diffSnapshot(indexRows([vanished]), [row('elytra', 14)])).toEqual([row('elytra', 14)]);
    });
});
