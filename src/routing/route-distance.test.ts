/**
 * Unit tests for src/routing/route-distance.ts
 */
import { describe, expect, test } from 'vitest';

import { calculateRouteDistance, toOverworldEquivalent } from './route-distance.js';

const OVERWORLD = 'overworld';
const THE_NETHER = 'the_nether';

describe('toOverworldEquivalent', () => {
    test('returns same coords for overworld', () => {
        const result = toOverworldEquivalent(100, 200, OVERWORLD);
        expect(result).toEqual({ x: 100, z: 200 });
    });

    test('multiplies coords by 8 for nether', () => {
        const result = toOverworldEquivalent(100, 200, THE_NETHER);
        expect(result).toEqual({ x: 800, z: 1600 });
    });

    test('handles nether case-insensitively', () => {
        expect(toOverworldEquivalent(10, 20, 'NETHER')).toEqual({ x: 80, z: 160 });
        expect(toOverworldEquivalent(10, 20, 'The_Nether')).toEqual({ x: 80, z: 160 });
    });

    test('handles negative coordinates for world conversion', () => {
        const result = toOverworldEquivalent(-50, -100, THE_NETHER);
        expect(result).toEqual({ x: -400, z: -800 });
    });
});

describe('calculateRouteDistance', () => {
    test('calculates distance between overworld points', () => {
        // Distance from (0,0) to (3,4) = 5
        const distribution = calculateRouteDistance(0, 0, OVERWORLD, 3, 4, OVERWORLD);
        expect(distribution).toBeCloseTo(5, 5);
    });

    test('calculates distance from overworld to nether using OW-equivalent', () => {
        // Nether point (10, 0) = OW-equivalent (80, 0)
        // Distance from origin = 80
        const distribution = calculateRouteDistance(0, 0, OVERWORLD, 10, 0, THE_NETHER);
        expect(distribution).toBeCloseTo(80, 5);
    });

    test('calculates distance between nether points using OW-equivalent', () => {
        // (0,0) nether = (0,0) OW-equiv
        // (10,0) nether = (80,0) OW-equiv
        // Distance = 80
        const distribution = calculateRouteDistance(0, 0, 'the_nether', 10, 0, 'the_nether');
        expect(distribution).toBeCloseTo(80, 5);
    });

    test('handles negative coordinates for route distance', () => {
        const distribution = calculateRouteDistance(-3, -4, 'overworld', 0, 0, 'overworld');
        expect(distribution).toBeCloseTo(5, 5);
    });
});
