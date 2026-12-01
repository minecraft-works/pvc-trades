/**
 * Unit tests for shared tile coordinate utilities
 * 
 * @module tile-coords.test
 */

import { describe, expect,test } from 'vitest';

import {
    getTileBounds,
    getTileCoords,
    isCoordInTile} from './tile-coords.js';

// ============================================================================
// getTileCoords (simple version for max zoom)
// ============================================================================

describe('getTileCoords', () => {
    test('returns tile 0,0 for coordinates within first tile', () => {
        expect(getTileCoords(0, 0)).toEqual({ tileX: 0, tileZ: 0 });
        expect(getTileCoords(100, 200)).toEqual({ tileX: 0, tileZ: 0 });
        expect(getTileCoords(511, 511)).toEqual({ tileX: 0, tileZ: 0 });
    });

    test('increments tile at boundary', () => {
        expect(getTileCoords(512, 512)).toEqual({ tileX: 1, tileZ: 1 });
        expect(getTileCoords(1024, 1536)).toEqual({ tileX: 2, tileZ: 3 });
    });

    test('handles negative coordinates', () => {
        expect(getTileCoords(-1, -1)).toEqual({ tileX: -1, tileZ: -1 });
        expect(getTileCoords(-69, 64)).toEqual({ tileX: -1, tileZ: 0 });
        expect(getTileCoords(-512, -512)).toEqual({ tileX: -1, tileZ: -1 });
        expect(getTileCoords(-513, -513)).toEqual({ tileX: -2, tileZ: -2 });
    });

    test('respects custom tile size', () => {
        expect(getTileCoords(256, 256, 256)).toEqual({ tileX: 1, tileZ: 1 });
        expect(getTileCoords(100, 100, 128)).toEqual({ tileX: 0, tileZ: 0 });
        expect(getTileCoords(128, 128, 128)).toEqual({ tileX: 1, tileZ: 1 });
    });

    test('handles exact boundary values', () => {
        // At boundary - should be in next tile
        expect(getTileCoords(512, 0)).toEqual({ tileX: 1, tileZ: 0 });
        expect(getTileCoords(0, 512)).toEqual({ tileX: 0, tileZ: 1 });
        
        // Just before boundary - still in current tile
        expect(getTileCoords(511.9, 0)).toEqual({ tileX: 0, tileZ: 0 });
    });
});

// ============================================================================
// getTileBounds
// ============================================================================

describe('getTileBounds', () => {
    test('calculates bounds for tile at origin', () => {
        const bounds = getTileBounds(0, 0, 512);
        expect(bounds).toEqual({ west: 0, east: 512, north: 0, south: 512 });
    });

    test('calculates bounds for positive tiles', () => {
        const bounds = getTileBounds(1, 2, 512);
        expect(bounds).toEqual({ west: 512, east: 1024, north: 1024, south: 1536 });
    });

    test('calculates bounds for negative tiles', () => {
        const bounds = getTileBounds(-1, -1, 512);
        expect(bounds).toEqual({ west: -512, east: 0, north: -512, south: 0 });
    });

    test('scales correctly with zoom 4 tile size', () => {
        const bounds = getTileBounds(0, 0, 8192);
        expect(bounds).toEqual({ west: 0, east: 8192, north: 0, south: 8192 });
    });
});

// ============================================================================
// isCoordInTile
// ============================================================================

describe('isCoordInTile', () => {
    test('returns true for coordinates inside tile', () => {
        expect(isCoordInTile(100, 200, 0, 0, 512)).toBe(true);
        expect(isCoordInTile(0, 0, 0, 0, 512)).toBe(true);
        expect(isCoordInTile(511, 511, 0, 0, 512)).toBe(true);
    });

    test('returns false for coordinates outside tile', () => {
        expect(isCoordInTile(512, 0, 0, 0, 512)).toBe(false);
        expect(isCoordInTile(0, 512, 0, 0, 512)).toBe(false);
        expect(isCoordInTile(-1, 0, 0, 0, 512)).toBe(false);
    });

    test('handles negative tiles correctly', () => {
        expect(isCoordInTile(-100, -200, -1, -1, 512)).toBe(true);
        expect(isCoordInTile(-512, -512, -1, -1, 512)).toBe(true); // lower-left corner (inclusive)
        expect(isCoordInTile(-513, -513, -1, -1, 512)).toBe(false); // outside tile -1,-1 (in tile -2,-2)
        expect(isCoordInTile(-1, -1, -1, -1, 512)).toBe(true);
    });
});

// ============================================================================
// Cross-module consistency tests
// ============================================================================

describe('Cross-module consistency', () => {
    test('tile bounds are consistent with coordinate calculation', () => {
        const testCoords: [number, number][] = [
            [100, 200], [600, -100], [-300, 400], [8000, 8000]
        ];
        
        for (const [x, z] of testCoords) {
            const { tileX, tileZ } = getTileCoords(x, z, 512);
            const bounds = getTileBounds(tileX, tileZ, 512);
            
            // Coordinate should be within its tile's bounds
            expect(x).toBeGreaterThanOrEqual(bounds.west);
            expect(x).toBeLessThan(bounds.east);
            expect(z).toBeGreaterThanOrEqual(bounds.north);
            expect(z).toBeLessThan(bounds.south);
        }
    });

    test('isCoordInTile is consistent with getTileCoords', () => {
        const testCoords: [number, number][] = [
            [100, 200], [600, -100], [-300, 400], [0, 0], [511, 511]
        ];
        
        for (const [x, z] of testCoords) {
            const { tileX, tileZ } = getTileCoords(x, z, 512);
            expect(isCoordInTile(x, z, tileX, tileZ, 512)).toBe(true);
            
            // Should NOT be in adjacent tiles
            expect(isCoordInTile(x, z, tileX + 1, tileZ, 512)).toBe(false);
            expect(isCoordInTile(x, z, tileX, tileZ + 1, 512)).toBe(false);
        }
    });
});

describe('getTileCoords', () => {
    test('calculates tile for positive coordinates', () => {
        expect(getTileCoords(0, 0)).toEqual({ tileX: 0, tileZ: 0 });
        expect(getTileCoords(100, 200)).toEqual({ tileX: 0, tileZ: 0 });
        expect(getTileCoords(511, 511)).toEqual({ tileX: 0, tileZ: 0 });
        expect(getTileCoords(512, 512)).toEqual({ tileX: 1, tileZ: 1 });
        expect(getTileCoords(1024, 1536)).toEqual({ tileX: 2, tileZ: 3 });
    });

    test('calculates tile for negative coordinates', () => {
        expect(getTileCoords(-1, -1)).toEqual({ tileX: -1, tileZ: -1 });
        expect(getTileCoords(-69, 64)).toEqual({ tileX: -1, tileZ: 0 });
        expect(getTileCoords(-512, -512)).toEqual({ tileX: -1, tileZ: -1 });
        expect(getTileCoords(-513, -513)).toEqual({ tileX: -2, tileZ: -2 });
    });

    test('respects custom tile size for coords calculation', () => {
        expect(getTileCoords(256, 256, 256)).toEqual({ tileX: 1, tileZ: 1 });
        expect(getTileCoords(100, 100, 128)).toEqual({ tileX: 0, tileZ: 0 });
        expect(getTileCoords(128, 128, 128)).toEqual({ tileX: 1, tileZ: 1 });
    });
});
