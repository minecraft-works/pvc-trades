/**
 * Unit tests for the Nearby filter's radius check and URL value (src/search/nearby.ts)
 */
import { describe, expect, test } from 'vitest';

import { distanceFrom, formatRadius, type NearbyFilter, readNearbyValue, SPAWN_ORIGIN, toNearbyValue } from './nearby.js';

const NEAR_ME: NearbyFilter = { radius: 1000, origin: 'me' };

describe('distances and the radius', () => {
    test('measure in overworld blocks, Nether coordinates ×8', () => {
        const inNether = { x: 25, z: 0, world: 'the_nether', kind: 'last' } as const;
        expect(distanceFrom(inNether, { x: 200, z: 0, world: 'World' })).toBe(0);
        expect(distanceFrom(SPAWN_ORIGIN, { x: 30, z: 40, world: 'world_nether' })).toBe(400);
    });

});

describe('URL value', () => {
    test('round-trips origin and radius', () => {
        expect(toNearbyValue(NEAR_ME)).toBe('me-1000');
        expect(readNearbyValue('me-1000')).toEqual(NEAR_ME);
        expect(readNearbyValue(' Spawn-250 ')).toEqual({ radius: 250, origin: 'spawn' });
    });

    test.each([null, '', 'me', 'home-500', 'me-0', 'me-200000', 'me--5', 'me-1.5'])('ignores %j', (value) => {
        expect(readNearbyValue(value)).toBeUndefined();
    });
});

describe('formatRadius', () => {
    test('radii in few characters', () => {
        expect([250, 1000, 2500, 5000].map(radius => formatRadius(radius))).toEqual(['250', '1k', '2.5k', '5k']);
    });
});
