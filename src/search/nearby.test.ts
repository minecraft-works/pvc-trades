/**
 * Unit tests for the Nearby filter's radius check and URL value (src/search/nearby.ts)
 */
import { describe, expect, test } from 'vitest';

import { distanceFrom, formatRadius, isWithinRadius, type NearbyFilter, readNearbyValue, SPAWN_ORIGIN, toNearbyValue } from './nearby.js';

const NEAR_ME: NearbyFilter = { radius: 1000, origin: 'me' };

describe('distances and the radius', () => {
    test('measure in overworld blocks, Nether coordinates ×8', () => {
        const inNether = { x: 25, z: 0, world: 'the_nether', kind: 'last' } as const;
        expect(distanceFrom(inNether, { x: 200, z: 0, world: 'World' })).toBe(0);
        expect(distanceFrom(SPAWN_ORIGIN, { x: 30, z: 40, world: 'world_nether' })).toBe(400);
    });

    test('End shops count from the End\'s 0, 0 and are never nearby', () => {
        const live = { x: 3000, z: 4000, world: 'overworld', kind: 'live' } as const;
        expect(distanceFrom(live, { x: 30, z: 40, world: 'world_the_end' })).toBe(50);
        expect(isWithinRadius({ radius: 5000, origin: 'me' }, live, { x: 30, z: 40, world: 'world_the_end' })).toBe(false);
        expect(isWithinRadius({ radius: 5000, origin: 'me' }, live, { x: 3000, z: 4000, world: 'world' })).toBe(true);
        expect(isWithinRadius({ radius: 499, origin: 'spawn' }, SPAWN_ORIGIN, { x: 300, z: 400, world: 'world' })).toBe(false);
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
