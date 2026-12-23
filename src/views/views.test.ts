import { describe, expect, it } from 'vitest';

import { countShops, type KeyPress, parseViewHash, readViewEntry, shopSetKey, stepView, tabKeyStep, viewHash, VIEWS } from './views.js';

/**
 * A key press for the tests
 * @param key - The key
 * @param modifiers - Alt, Ctrl, ⌘ or Shift held
 * @returns The press
 */
function press(key: string, modifiers: Partial<KeyPress> = {}): KeyPress {
    return { key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...modifiers };
}

describe('parseViewHash', () => {
    it('reads the trades from no fragment and a view from its own', () => {
        expect(parseViewHash('')).toBe('trades');
        expect(parseViewHash('#')).toBe('trades');
        expect(parseViewHash('#map-art')).toBe('map-art');
        expect(parseViewHash('#map')).toBe('map');
    });

    it('leaves a fragment that names no view to its owner', () => {
        expect(parseViewHash('#trades')).toBeUndefined();
        expect(parseViewHash('#cart=abc')).toBeUndefined();
    });

    it('round-trips every view through its fragment', () => {
        for (const view of VIEWS) {
            expect(parseViewHash(viewHash(view))).toBe(view);
        }
    });
});

describe('readViewEntry', () => {
    it('reads the view before and the shop, for an entry made by choosing a view', () => {
        expect(readViewEntry({ viewBack: 'trades' })).toEqual({ viewBack: 'trades' });
        const shop = { x: 1, y: 64, z: -2, world: 'world' };
        expect(readViewEntry({ viewBack: 'collectables', shop })).toEqual({ viewBack: 'collectables', shop });
    });

    it('reads how many entries the view\'s visit made, a whole number from one', () => {
        expect(readViewEntry({ viewBack: 'trades', steps: 3 })).toEqual({ viewBack: 'trades', steps: 3 });
        expect(readViewEntry({ viewBack: 'trades', steps: 0 })).toEqual({ viewBack: 'trades' });
        expect(readViewEntry({ viewBack: 'trades', steps: 1.5 })).toEqual({ viewBack: 'trades' });
    });

    it('is nothing for an entry made otherwise, or a state naming no view', () => {
        expect(readViewEntry(undefined)).toBeUndefined();
        expect(readViewEntry({ viewBack: 'banners' })).toBeUndefined();
        expect(readViewEntry({ viewBack: 'trades', shop: { x: '1' } })).toBeUndefined();
    });
});

describe('stepView', () => {
    const all = ['trades', 'map', 'map-art', 'collectables'] as const;

    it('steps with the arrows, round from the ends, and jumps with Home and End', () => {
        expect(stepView(all, 'trades', press('ArrowRight'))).toBe('map');
        expect(stepView(all, 'collectables', press('ArrowRight'))).toBe('trades');
        expect(stepView(all, 'trades', press('ArrowLeft'))).toBe('collectables');
        expect(stepView(all, 'map-art', press('Home'))).toBe('trades');
        expect(stepView(all, 'map', press('End'))).toBe('collectables');
    });

    it('skips tabs that cannot be chosen yet', () => {
        expect(stepView(['trades', 'map', 'collectables'], 'map', press('ArrowRight'))).toBe('collectables');
        expect(stepView(['trades', 'collectables'], 'map-art', press('ArrowRight'))).toBe('trades');
        expect(stepView(['trades', 'collectables'], 'map-art', press('ArrowLeft'))).toBe('collectables');
    });

    it('ignores other keys', () => {
        expect(stepView(all, 'trades', press('Enter'))).toBeUndefined();
        expect(stepView([], 'trades', press('ArrowRight'))).toBeUndefined();
    });

    it('leaves a key with a modifier to the browser: Alt+← is Back', () => {
        expect(stepView(all, 'map', press('ArrowLeft', { altKey: true }))).toBeUndefined();
        expect(stepView(all, 'map', press('ArrowRight', { metaKey: true }))).toBeUndefined();
        expect(stepView(all, 'map', press('Home', { ctrlKey: true }))).toBeUndefined();
        expect(stepView(all, 'map', press('End', { shiftKey: true }))).toBeUndefined();
    });
});

describe('shopSetKey', () => {
    it('is the same for the same shops, in any order and however many trades each', () => {
        const a = { x: 1, y: 64, z: 2, world: 'overworld' };
        const b = { x: 5, y: 70, z: 9, world: 'the_nether' };
        expect(shopSetKey([a, b, a])).toBe(shopSetKey([b, a]));
        expect(shopSetKey([a])).not.toBe(shopSetKey([a, b]));
        expect(shopSetKey([])).toBe('');
    });
});

describe('countShops', () => {
    it('counts each shop once, telling worlds apart', () => {
        const trades = [
            { x: 1, y: 64, z: 2, world: 'overworld' },
            { x: 1, y: 64, z: 2, world: 'overworld' },
            { x: 1, y: 64, z: 2, world: 'the_nether' },
            { x: 1, y: 65, z: 2, world: 'overworld' },
        ];
        expect(countShops(trades)).toBe(3);
    });
});

describe('a run of key moves along the tabs', () => {
    it('makes one entry, then takes its place, and goes Back when it returns to where it started', () => {
        expect(tabKeyStep(false, { viewBack: 'trades', steps: 1 }, 'map')).toBe('push');
        expect(tabKeyStep(true, { viewBack: 'trades', steps: 1 }, 'map')).toBe('replace');
        expect(tabKeyStep(true, { viewBack: 'trades', steps: 1 }, 'trades')).toBe('back');
    });

    it('starts a new step from an entry no run made: the page\'s first, a shop picked on the map', () => {
        expect(tabKeyStep(true, undefined, 'map')).toBe('push');
        expect(tabKeyStep(true, { viewBack: 'trades', steps: 2 }, 'trades')).toBe('push');
    });
});