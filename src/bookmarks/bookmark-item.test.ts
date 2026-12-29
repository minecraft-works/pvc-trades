import { describe, expect, test } from 'vitest';

import {
    bookmarkCoordsInWorld,
    bookmarkDisplayLabel,
    colorForCoords,
    createBookmarkId,
    hslToHex,
    idealLinkedCoords,
    isBookmarkEnabled,
    isValidHexColor,
    linkableBookmarksFor,
    linkBookmarks,
    linkedWorldFor,
    mergeBookmarkLabels,
    normalizeBookmarkColor,
    unlinkBookmark,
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

    test('computes linked Overworld/Nether portal coordinates and resolves world coordinates', () => {
        expect(linkedWorldFor('overworld')).toBe('the_nether');
        expect(linkedWorldFor('the_nether')).toBe('overworld');
        expect(linkedWorldFor('the_end')).toBeUndefined();

        expect(idealLinkedCoords(800, 64, -160, 'overworld')).toEqual({ x: 100, y: 64, z: -20, world: 'the_nether' });
        expect(idealLinkedCoords(15, 128, -40, 'the_nether')).toEqual({ x: 120, y: 128, z: -320, world: 'overworld' });
        expect(idealLinkedCoords(0, 64, 0, 'the_end')).toBeUndefined();

        const bm = { x: 800, y: 64, z: -160, world: 'overworld' as const, linked: { x: 95, y: 128, z: -18, world: 'the_nether' as const } };
        expect(bookmarkCoordsInWorld(bm, 'overworld')).toEqual({ x: 800, y: 64, z: -160, world: 'overworld', isLinked: false });
        expect(bookmarkCoordsInWorld(bm, 'the_nether')).toEqual({ x: 95, y: 128, z: -18, world: 'the_nether', isLinked: true });
        expect(bookmarkCoordsInWorld(bm, 'the_end')).toBeUndefined();
    });

    test('links Overworld and Nether bookmarks taking the Overworld color and merging labels, and unlinks cleanly', () => {
        expect(mergeBookmarkLabels('Base', 'Nether Hub')).toBe('Base / Nether Hub');
        expect(mergeBookmarkLabels('Base', 'base')).toBe('Base');
        expect(mergeBookmarkLabels(undefined, 'Nether Hub')).toBe('Nether Hub');
        expect(mergeBookmarkLabels('', '')).toBeUndefined();

        const ow = { id: 'bm_ow', x: 800, y: 64, z: -160, world: 'overworld' as const, label: 'Base', color: colorForCoords(800, -160, 'overworld'), addedAt: 10 };
        const nether = { id: 'bm_ne', x: 90, y: 128, z: -15, world: 'the_nether' as const, label: 'Portal', color: colorForCoords(90, -15, 'the_nether'), addedAt: 20 };
        const farNether = { id: 'bm_far', x: 500, y: 128, z: 500, world: 'the_nether' as const, color: colorForCoords(500, 500, 'the_nether'), addedAt: 30 };

        expect(linkableBookmarksFor(ow, [ow, farNether, nether]).map(item => item.id)).toEqual(['bm_ne', 'bm_far']);

        const linked = linkBookmarks(nether, ow);
        expect(linked?.removedId).toBe('bm_ne');
        expect(linked?.merged).toEqual({
            id: 'bm_ow',
            x: 800,
            y: 64,
            z: -160,
            world: 'overworld',
            label: 'Base / Portal',
            color: colorForCoords(800, -160, 'overworld'),
            addedAt: 20,
            linked: { x: 90, y: 128, z: -15, world: 'the_nether' },
        });

        const split = linked ? unlinkBookmark(linked.merged, 'bm_new') : undefined;
        expect(split?.primary.linked).toBeUndefined();
        expect(split?.primary.world).toBe('overworld');
        expect(split?.detached).toEqual({
            id: 'bm_new',
            x: 90,
            y: 128,
            z: -15,
            world: 'the_nether',
            label: 'Base / Portal',
            color: colorForCoords(90, -15, 'the_nether'),
            addedAt: 20,
        });
    });
});
