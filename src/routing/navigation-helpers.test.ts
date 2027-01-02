/**
 * Unit tests for src/routing/navigation-helpers.ts
 */
import { describe, expect, test } from 'vitest';

import { ARRIVAL_DWELL_MS } from '../contracts/route.js';
import { createTrade } from '../test-fixtures.js';
import {
    buildMarkerContent, buildStopTooltip, calculateTotalRouteDistance, describeHeightToStop, describeTimeToStop, distanceToStop, getZoomForHeight, holdUntickedStops,
    trackArrival,
} from './navigation-helpers.js';
import type { RouteStop } from './route-stop.js';

// String constants to avoid duplication
const OVERWORLD = 'overworld';
const THE_NETHER = 'the_nether';

// ============================================================================
// Shopping & Navigation Helpers Tests
// ============================================================================

// Helper functions for route tests
const createRouteStop = (x: number, z: number, world = OVERWORLD): RouteStop => ({
    x, z, world,
    type: 'shop',
    y: 64,
    displayX: world === THE_NETHER ? x * 8 : x,
    displayZ: world === THE_NETHER ? z * 8 : z,
    isNether: world === THE_NETHER
});

const createStopWithCartItem = (name: string, quantity: number, isNether = false, x = 100, z = 200): RouteStop => ({
    x, z, isNether,
    type: 'shop',
    y: 64,
    world: isNether ? THE_NETHER : OVERWORLD,
    displayX: isNether ? x * 8 : x,
    displayZ: isNether ? z * 8 : z,
    cartItem: {
        quantity,
        trade: createTrade(1, 1, name, 1, isNether ? THE_NETHER : OVERWORLD),
    }
});

describe('calculateTotalRouteDistance', () => {
    test('returns 0 for empty route', () => {
        expect(calculateTotalRouteDistance([])).toBe(0);
    });

    test('calculates distance from origin to single stop', () => {
        const route = [createRouteStop(100, 0)];
        expect(calculateTotalRouteDistance(route)).toBe(100);
    });

    test('calculates distance through multiple stops', () => {
        const route = [
            createRouteStop(100, 0),
            createRouteStop(100, 100)
        ];
        // From (0,0) to (100,0) = 100, then (100,0) to (100,100) = 100
        expect(calculateTotalRouteDistance(route)).toBe(200);
    });

    test('uses custom start position', () => {
        const route = [createRouteStop(100, 100)];
        // From (50, 50) to (100, 100) = hypot(50, 50) ≈ 70.7
        const distance = calculateTotalRouteDistance(route, 50, 50, OVERWORLD);
        expect(distance).toBeCloseTo(70.71, 1);
    });

    test('handles cross-dimension travel', () => {
        const route = [createRouteStop(100, 100, THE_NETHER)];
        // From overworld (0,0) to nether (100,100) which is equivalent to (800,800) in overworld
        const distance = calculateTotalRouteDistance(route, 0, 0, OVERWORLD);
        expect(distance).toBeCloseTo(Math.hypot(800, 800), 0);
    });
});

describe('buildMarkerContent', () => {
    test('builds numbered marker for incomplete stop', () => {
        const html = buildMarkerContent(false, 1, false);
        expect(html).toBe('<div class="nav-marker">1</div>');
    });

    test('builds checkmark marker for completed stop', () => {
        const html = buildMarkerContent(true, 99, false);
        expect(html).toContain('✓');
        expect(html).toContain('nav-marker--completed');
        expect(html).not.toContain('99'); // Index ignored when completed
    });

    test('includes nether indicator for nether stops', () => {
        const html = buildMarkerContent(false, 2, true);
        expect(html).toContain('🔥');
        expect(html).toContain('nether-indicator');
        expect(html).toContain('2');
    });

    test('includes nether indicator on completed nether stop', () => {
        const html = buildMarkerContent(true, 1, true);
        expect(html).toContain('✓');
        expect(html).toContain('🔥');
    });
});

describe('buildStopTooltip', () => {
    test('shows item quantity and name', () => {
        const stop = createStopWithCartItem('Diamond Pickaxe', 3);
        const tooltip = buildStopTooltip(stop, false);
        expect(tooltip).toBe('3× Diamond Pickaxe');
    });

    test('prefixes with checkmark when completed', () => {
        const stop = createStopWithCartItem('Iron Sword', 1);
        const tooltip = buildStopTooltip(stop, true);
        expect(tooltip).toContain('✓');
        expect(tooltip).toContain('(completed)');
    });

    test('says an open stop is sold out; a completed one only that it is done', () => {
        const stop = createStopWithCartItem('Iron Sword', 1);
        expect(buildStopTooltip(stop, false, true)).toBe('1× Iron Sword (sold out)');
        expect(buildStopTooltip(stop, true, true)).toBe('✓ 1× Iron Sword (completed)');
    });

    test('shows nether coordinates for nether stops', () => {
        const stop = createStopWithCartItem('Blaze Rod', 5, true, 50, 75);
        const tooltip = buildStopTooltip(stop, false);
        expect(tooltip).toContain('Nether: 50, 75');
        expect(tooltip).toContain('(OW: 400, 600)'); // 50*8, 75*8
    });

    test('shows "Stop" for stops without cart item', () => {
        const stop: RouteStop = {
            type: 'shop',
            x: 0, y: 64, z: 0,
            world: OVERWORLD,
            displayX: 0, displayZ: 0,
            isNether: false
        };
        const tooltip = buildStopTooltip(stop, false);
        expect(tooltip).toBe('Stop');
    });
});

// ============================================================================
// getZoomForHeight
// ============================================================================

describe('getZoomForHeight', () => {
    // Linear interpolation: Y=63 → zoom 2, Y=300 → zoom -3
    // slope = (−3 − 2) / (300 − 63) = −5 / 237

    test('returns max zoom at or below ground level (Y ≤ 63)', () => {
        expect(getZoomForHeight(-64)).toBe(2);
        expect(getZoomForHeight(0)).toBe(2);
        expect(getZoomForHeight(63)).toBe(2);
    });

    test('returns min zoom at or above max height (Y ≥ 300)', () => {
        expect(getZoomForHeight(300)).toBe(-3);
        expect(getZoomForHeight(320)).toBe(-3);
        expect(getZoomForHeight(500)).toBe(-3);
    });

    test('returns exact midpoint zoom at midpoint height', () => {
        const midY = (63 + 300) / 2; // 181.5
        const midZoom = (2 + -3) / 2; // -0.5
        expect(getZoomForHeight(midY)).toBeCloseTo(midZoom, 5);
    });

    test('interpolates linearly between boundaries', () => {
        // At Y=63: zoom = 2, at Y=300: zoom = -3
        // Quarter: Y = 63 + 0.25 * 237 = 122.25, zoom = 2 + 0.25 * (-5) = 0.75
        expect(getZoomForHeight(122.25)).toBeCloseTo(0.75, 5);
        // Three-quarters: Y = 63 + 0.75 * 237 = 240.75, zoom = 2 + 0.75 * (-5) = -1.75
        expect(getZoomForHeight(240.75)).toBeCloseTo(-1.75, 5);
    });

    test('is monotonically decreasing within range', () => {
        const heights = [63, 80, 100, 120, 150, 200, 250, 300];
        for (let index = 1; index < heights.length; index++) {
            const previousZoom = getZoomForHeight(heights[index - 1] ?? 0);
            const currentZoom = getZoomForHeight(heights[index] ?? 0);
            expect(currentZoom).toBeLessThanOrEqual(previousZoom);
        }
    });

    test('handles negative Y values (below bedrock)', () => {
        expect(getZoomForHeight(-64)).toBe(2);
        expect(getZoomForHeight(-1)).toBe(2);
    });
});

/**
 * The next stop at a distance
 * @param distance - Blocks horizontally
 * @param height - Blocks up or down
 * @param key - The stop
 * @returns What trackArrival takes
 */
function at(distance: number, height = 0, key = 'a'): { key: string; distance: number; height: number } {
    return { key, distance, height };
}

describe('trackArrival', () => {
    test('a stop is reached after standing within 4 blocks of it for 5 seconds', () => {
        const { arrival } = trackArrival(undefined, at(3.9), 1000);
        expect(trackArrival(arrival, at(1), 1000 + ARRIVAL_DWELL_MS - 100).reached).toBe(false);
        expect(trackArrival(arrival, at(1), 1000 + ARRIVAL_DWELL_MS).reached).toBe(true);
    });

    test('leaving, or another next stop, starts over', () => {
        const { arrival } = trackArrival(undefined, at(2), 0);
        const left = trackArrival(arrival, at(4.5), 3000);
        expect(left.arrival).toBeUndefined();
        const back = trackArrival(left.arrival, at(2), 4000);
        expect(trackArrival(back.arrival, at(2), 6000).reached).toBe(false);
        expect(trackArrival(back.arrival, at(2), 9000).reached).toBe(true);
        expect(trackArrival(arrival, at(2, 0, 'b'), 6000)).toEqual({ arrival: { key: 'b', since: 6000 }, reached: false });
    });

    test('4 or more blocks away, or 4 or more up or down, is not at the stop', () => {
        expect(trackArrival(undefined, at(4), 0).arrival).toBeUndefined();
        expect(trackArrival(undefined, at(0, 4), 0).arrival).toBeUndefined();
        expect(trackArrival({ key: 'a', since: 0 }, undefined, 9000)).toEqual({ arrival: undefined, reached: false });
    });
});

describe('distanceToStop', () => {
    const stop = { x: 100, y: 64, z: 200, world: 'World' };

    test('measures across and up or down in the same world', () => {
        expect(distanceToStop({ x: 97, y: 66, z: 196, world: 'overworld' }, stop)).toEqual({ distance: 5, height: 2 });
    });

    test('a place in another world is never at the stop, even where its coordinates map onto it', () => {
        // Nether (12.5, 25) is overworld (100, 200)
        expect(distanceToStop({ x: 12.5, y: 64, z: 25, world: 'the_nether' }, stop)).toEqual({ distance: Infinity, height: Infinity });
        expect(distanceToStop({ x: 800, y: 64, z: 400, world: 'overworld' }, { x: 100, y: 64, z: 50, world: 'World_nether' }).distance).toBe(Infinity);
    });
});

describe('describeHeightToStop', () => {
    const stop = { x: 100, y: 64, z: 200, world: 'overworld' };

    test('says how far up or down a stop is', () => {
        expect(describeHeightToStop({ x: 100, y: 38, z: 190, world: 'overworld' }, stop)).toBe('\u25B2 26');
        expect(describeHeightToStop({ x: 100, y: 75.6, z: 190, world: 'overworld' }, stop)).toBe('\u25BC 12');
    });

    test('says nothing within the arrival height, or in another world', () => {
        expect(describeHeightToStop({ x: 0, y: 60.5, z: 0, world: 'overworld' }, stop)).toBe('');
        expect(describeHeightToStop({ x: 0, y: 4, z: 0, world: 'the_nether' }, stop)).toBe('');
    });
});

describe('holdUntickedStops', () => {
    const near = new Map([['a', at(3)], ['b', at(10)], ['c', at(1, 4)]]);
    const distanceTo = (key: string): ReturnType<typeof at> | undefined => near.get(key);

    test('a stop unticked while the player stands at it is held; one unticked elsewhere is not', () => {
        expect(holdUntickedStops(new Set(), { distanceTo, unticked: ['a', 'b', 'c', 'gone'] })).toEqual(new Set(['a']));
    });

    test('a held stop is let go once the player is outside its arrival area (or it left the route), and only then', () => {
        const held = new Set(['a']);
        expect(holdUntickedStops(held, { distanceTo, unticked: [] })).toBe(held);
        expect(holdUntickedStops(held, { unticked: [], distanceTo: () => at(4) })).toEqual(new Set());
        expect(holdUntickedStops(held, { unticked: [], distanceTo: () => near.get('gone') })).toEqual(new Set());
    });
});

describe('describeTimeToStop', () => {
    test('says the time at the game\'s speed: seconds to the nearest 5 (at least 5), else whole minutes', () => {
        expect(describeTimeToStop(600, 30, 'overworld')).toBe('about 20 s');
        expect(describeTimeToStop(10, 30, 'overworld')).toBe('about 5 s');
        expect(describeTimeToStop(1700, 30, 'overworld')).toBe('about 55 s');
        expect(describeTimeToStop(1760, 30, 'overworld')).toBe('about 1 min');
        expect(describeTimeToStop(5000, 30, 'overworld')).toBe('about 3 min');
    });

    test('in the Nether the game\'s speed is in Nether blocks: ×8 against the overworld distance', () => {
        // 600 Nether blocks are 4800 overworld ones; 30 Nether blocks a second are 240
        expect(describeTimeToStop(4800, 30, 'the_nether')).toBe('about 20 s');
        expect(describeTimeToStop(4800, 30, 'World_nether')).toBe('about 20 s');
        expect(describeTimeToStop(600, 1.9, 'the_nether')).toBe('');
    });

    test('says nothing below 2 blocks a second, without a speed, or in another world', () => {
        expect(describeTimeToStop(600, 1.9, 'overworld')).toBe('');
        expect(describeTimeToStop(600, undefined, 'overworld')).toBe('');
        expect(describeTimeToStop(Infinity, 30, 'overworld')).toBe('');
    });
});
