import { describe, expect, test } from 'vitest';

import { mapCoordsAcrossWorlds, syncCameraAcrossWorlds } from './dual-map-sync.js';

describe('mapCoordsAcrossWorlds', () => {
    test('scales coordinates 1:8 from Overworld to Nether and 8:1 back', () => {
        expect(mapCoordsAcrossWorlds(800, -400, 'overworld', 'the_nether')).toEqual({ x: 100, z: -50 });
        expect(mapCoordsAcrossWorlds(100, -50, 'the_nether', 'overworld')).toEqual({ x: 800, z: -400 });
        expect(mapCoordsAcrossWorlds(100, -50, 'overworld', 'overworld')).toEqual({ x: 100, z: -50 });
    });
});

describe('syncCameraAcrossWorlds', () => {
    test('converts Overworld to Nether at 1:8 blocks and +3 zoom', () => {
        expect(syncCameraAcrossWorlds({ x: 800, z: -1600, zoom: -4 }, 'overworld', 'the_nether', { min: -5, max: 6 }))
            .toEqual({ x: 100, z: -200, zoom: -1 });
    });

    test('converts Nether to Overworld at 8:1 blocks and -3 zoom', () => {
        expect(syncCameraAcrossWorlds({ x: 50, z: -100, zoom: 0 }, 'the_nether', 'overworld', { min: -8, max: 6 }))
            .toEqual({ x: 400, z: -800, zoom: -3 });
    });

    test('clamps the synced zoom to the target map bounds', () => {
        expect(syncCameraAcrossWorlds({ x: 0, z: 0, zoom: 5 }, 'overworld', 'the_nether', { min: -5, max: 6 }).zoom).toBe(6);
        expect(syncCameraAcrossWorlds({ x: 0, z: 0, zoom: -5 }, 'the_nether', 'overworld', { min: -7, max: 6 }).zoom).toBe(-7);
    });

    test('leaves coordinates unchanged for the same world', () => {
        expect(syncCameraAcrossWorlds({ x: 120, z: -30, zoom: -2 }, 'overworld', 'overworld', { min: -7, max: 6 }))
            .toEqual({ x: 120, z: -30, zoom: -2 });
    });
});
