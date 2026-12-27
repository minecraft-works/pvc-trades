/**
 * Unit tests for expanding stacked placed tiles (src/map/placed-expand.ts)
 */
import { describe, expect, test } from 'vitest';

import { EXPAND_MIN_ZOOM, expandGridOffsets, expandZoomTarget, MAX_EXPAND_TILES, SHOP_EXPAND_MIN_ZOOM } from './placed-expand.js';

describe('expandZoomTarget', () => {
    test('zooms straight to expandMinZoom in one click for close or same-spot stacks', () => {
        expect(expandZoomTarget(0, Number.POSITIVE_INFINITY, EXPAND_MIN_ZOOM, 6)).toBe(4);
        expect(expandZoomTarget(-2, 5.5, EXPAND_MIN_ZOOM, 6)).toBe(4);
        expect(expandZoomTarget(-1, Number.POSITIVE_INFINITY, SHOP_EXPAND_MIN_ZOOM, 6)).toBe(3);
    });

    test('fits the group bounds when items are spread wider than expandMinZoom allows', () => {
        expect(expandZoomTarget(-2, 2.2, EXPAND_MIN_ZOOM, 6)).toBe(2.2);
    });

    test('crosses the expand threshold even when already within 0.25 zoom levels of it', () => {
        expect(expandZoomTarget(3.9, Number.POSITIVE_INFINITY, EXPAND_MIN_ZOOM, 6)).toBe(4);
        expect(expandZoomTarget(2.9, Number.POSITIVE_INFINITY, SHOP_EXPAND_MIN_ZOOM, 6)).toBe(3);
    });

    test('returns undefined when already at or past expandMinZoom so capped stacks open a list', () => {
        expect(expandZoomTarget(4, Number.POSITIVE_INFINITY, EXPAND_MIN_ZOOM, 6)).toBeUndefined();
        expect(expandZoomTarget(3, Number.POSITIVE_INFINITY, SHOP_EXPAND_MIN_ZOOM, 6)).toBeUndefined();
    });
});

describe('expandGridOffsets', () => {
    test('returns empty for 0 and unshifted origin for 1', () => {
        expect(expandGridOffsets(0, 48)).toEqual([]);
        expect(expandGridOffsets(1, 48)).toEqual([{ dx: 0, dy: 0, behind: 0 }]);
    });

    test('places 2 tiles side by side, centered on the anchor', () => {
        expect(expandGridOffsets(2, 48)).toEqual([
            { dx: -24, dy: 0, behind: 0 },
            { dx: 24, dy: 0, behind: 0 },
        ]);
    });

    test('centers a partial last row (3 tiles form 2 on top, 1 centered below)', () => {
        expect(expandGridOffsets(3, 48)).toEqual([
            { dx: -24, dy: -24, behind: 0 },
            { dx: 24, dy: -24, behind: 0 },
            { dx: 0, dy: 24, behind: 0 },
        ]);
    });

    test('forms a 2x2 grid for 4 tiles with no overlapping centres', () => {
        const slots = expandGridOffsets(4, 48);
        expect(slots).toEqual([
            { dx: -24, dy: -24, behind: 0 },
            { dx: 24, dy: -24, behind: 0 },
            { dx: -24, dy: 24, behind: 0 },
            { dx: 24, dy: 24, behind: 0 },
        ]);
    });

    test('caps expansion at maxExpand and keeps the remainder behind the last tile', () => {
        const slots = expandGridOffsets(MAX_EXPAND_TILES + 5, 48);
        expect(slots).toHaveLength(MAX_EXPAND_TILES);
        expect(slots.slice(0, -1).every(slot => slot.behind === 0)).toBe(true);
        expect(slots.at(-1)?.behind).toBe(5);
    });
});
