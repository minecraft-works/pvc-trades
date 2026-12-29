import { describe, expect, test } from 'vitest';

import {
    bookmarkDisplayLabel,
    colorForCoords,
    createBookmarkId,
    hslToHex,
    isBookmarkEnabled,
    isValidHexColor,
    normalizeBookmarkColor,
} from './bookmark-item.js';

describe('bookmark-item', () => {
    test('validates and normalizes hex colours', () => {
        expect(isValidHexColor('#38f2a8')).toBe(true);
        expect(isValidHexColor('#38F2A8')).toBe(false);
        expect(isValidHexColor('red')).toBe(false);
        expect(normalizeBookmarkColor(' #38F2A8 ')).toBe('#38f2a8');
        expect(normalizeBookmarkColor('#fff')).toBeUndefined();
    });

    test('converts HSL to hex', () => {
        expect(hslToHex(0, 1, 0.5)).toBe('#ff0000');
        expect(hslToHex(120, 1, 0.5)).toBe('#00ff00');
        expect(hslToHex(240, 1, 0.5)).toBe('#0000ff');
    });

    test('maps coordinates geometrically to emissive colours and aligns Nether 8:1 with Overworld', () => {
        const east = colorForCoords(800, 0, 'overworld');
        const netherEast = colorForCoords(100, 0, 'the_nether');
        const west = colorForCoords(-800, 0, 'overworld');
        expect(isValidHexColor(east)).toBe(true);
        expect(netherEast).toBe(east);
        expect(west).not.toBe(east);
    });

    test('creates opaque bm_ ids', () => {
        const id = createBookmarkId(() => 0);
        expect(id).toBe('bm_000000000000');
        expect(id).toMatch(/^bm_[0-9a-z]{12}$/u);
    });

    test('formats display label with coordinate fallback and checks enabled state', () => {
        expect(bookmarkDisplayLabel({ label: '  Iron farm  ', x: 10, y: 64, z: -20 })).toBe('Iron farm');
        expect(bookmarkDisplayLabel({ label: ' '.repeat(3), x: 10, y: 64, z: -20 })).toBe('10, 64, -20');
        expect(bookmarkDisplayLabel({ x: 10, y: 64, z: -20 })).toBe('10, 64, -20');
        expect(isBookmarkEnabled({})).toBe(true);
        expect(isBookmarkEnabled({ disabled: false })).toBe(true);
        expect(isBookmarkEnabled({ disabled: true })).toBe(false);
    });
});
