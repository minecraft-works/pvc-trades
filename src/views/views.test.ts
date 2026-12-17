import { describe, expect, it } from 'vitest';

import { countShops, parseViewHash, stepView, viewHash } from './views.js';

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
        for (const view of ['trades', 'map', 'map-art', 'collectables'] as const) {
            expect(parseViewHash(viewHash(view))).toBe(view);
        }
    });
});

describe('stepView', () => {
    const all = ['trades', 'map', 'map-art', 'collectables'] as const;

    it('steps with the arrows, round from the ends, and jumps with Home and End', () => {
        expect(stepView(all, 'trades', 'ArrowRight')).toBe('map');
        expect(stepView(all, 'collectables', 'ArrowRight')).toBe('trades');
        expect(stepView(all, 'trades', 'ArrowLeft')).toBe('collectables');
        expect(stepView(all, 'map-art', 'Home')).toBe('trades');
        expect(stepView(all, 'map', 'End')).toBe('collectables');
    });

    it('skips tabs that cannot be chosen yet', () => {
        expect(stepView(['trades', 'map', 'collectables'], 'map', 'ArrowRight')).toBe('collectables');
        expect(stepView(['trades', 'collectables'], 'map-art', 'ArrowRight')).toBe('trades');
        expect(stepView(['trades', 'collectables'], 'map-art', 'ArrowLeft')).toBe('collectables');
    });

    it('ignores other keys', () => {
        expect(stepView(all, 'trades', 'Enter')).toBeUndefined();
        expect(stepView([], 'trades', 'ArrowRight')).toBeUndefined();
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
