/**
 * Navigation Helper Functions
 *
 * Pure functions for live navigation: route distances, marker content and
 * height-based zoom. The cart's shopping list is in cart/shopping-list.ts.
 *
 * @module routing/navigation-helpers
 */

import { ARRIVAL_DISTANCE, ARRIVAL_DWELL_MS } from '../contracts/route.js';
import { formatQuantity, getResultTitle } from '../formatting.js';
import { getWorldId } from '../map/worlds.js';
import { calculateRouteDistance, toOverworldEquivalent } from './route-distance.js';
import type { RouteStop } from './route-stop.js';

/** Height-based zoom configuration for navigation map */
const ZOOM_HEIGHT = {
    /** Player Y coordinate at which zoom is at maximum (ground level) */
    MIN_HEIGHT: 63,
    /** Player Y coordinate at which zoom is at minimum (high altitude) */
    MAX_HEIGHT: 300,
    /** Zoom level at MIN_HEIGHT (closest / most detail) */
    MAX_ZOOM: 2,
    /** Zoom level at MAX_HEIGHT (furthest / most overview) */
    MIN_ZOOM: -3,
} as const;

// ============================================================================
// Public API
// ============================================================================

/**
 * Calculate total route distance across all stops.
 * Accounts for cross-dimension travel (overworld/nether coordinate scaling).
 *
 * @param route - Array of route stops to calculate distance for
 * @param startX - Starting X coordinate (default 0)
 * @param startZ - Starting Z coordinate (default 0)
 * @param startWorld - Starting world (default 'overworld')
 * @returns Total distance in blocks
 *
 * @example
 * const route = computeRoute(cart);
 * const distance = calculateTotalRouteDistance(route, playerX, playerZ, 'overworld');
 */
export function calculateTotalRouteDistance(
    route: readonly RouteStop[],
    startX = 0,
    startZ = 0,
    startWorld = 'overworld'
): number {
    if (route.length === 0) { return 0; }

    let total = 0;
    let previousX = startX;
    let previousZ = startZ;
    let previousWorld = startWorld;

    for (const stop of route) {
        total += calculateRouteDistance(previousX, previousZ, previousWorld, stop.x, stop.z, stop.world);
        previousX = stop.x;
        previousZ = stop.z;
        previousWorld = stop.world;
    }

    return total;
}

/**
 * Build marker HTML content for a route stop.
 * Pure function for generating Leaflet marker HTML.
 *
 * @param isCompleted - Whether the stop is marked as visited
 * @param index - Display index for incomplete stops (ignored if completed)
 * @param isNetherStop - Whether this is a nether stop (shows fire indicator)
 * @returns HTML string for the marker content
 */
export function buildMarkerContent(isCompleted: boolean, index: number, isNetherStop: boolean): string {
    const netherIndicator = isNetherStop ? '<span class="nether-indicator">🔥</span>' : '';
    if (isCompleted) {
        return `<div class="nav-marker nav-marker--completed">✓${netherIndicator}</div>`;
    }
    return `<div class="nav-marker">${index}${netherIndicator}</div>`;
}

/**
 * Build tooltip text for a route stop.
 * Shows item info and coordinates, with special formatting for nether stops.
 *
 * @param stop - The route stop to build tooltip for
 * @param isCompleted - Whether the stop is marked as visited
 * @param soldOut - Whether its shop has none of the item left to sell (cart/stop-availability.ts)
 * @returns Multi-line tooltip string
 */
export function buildStopTooltip(stop: Readonly<RouteStop>, isCompleted: boolean, soldOut = false): string {
    let text = stop.cartItem
        ? formatQuantity(stop.cartItem.quantity, getResultTitle(stop.cartItem.trade))
        : 'Stop';

    if (isCompleted) {
        text = `✓ ${text} (completed)`;
    } else if (soldOut) {
        text += ' (sold out)';
    }

    if (stop.isNether) {
        text += `\nNether: ${stop.x}, ${stop.z}`;
        text += `\n(OW: ${stop.displayX}, ${stop.displayZ})`;
    }
    return text;
}

/**
 * Calculate zoom level based on player Y coordinate (height).
 * Uses linear interpolation between ground level and high altitude.
 * At or below MIN_HEIGHT → MAX_ZOOM (closest).
 * At or above MAX_HEIGHT → MIN_ZOOM (furthest).
 * Between them → linearly interpolated.
 *
 * @param y - Player Y coordinate (height in Minecraft blocks)
 * @returns Zoom level (continuous) from MIN_ZOOM to MAX_ZOOM
 *
 * @example
 * getZoomForHeight(63);  // 2 (ground level — max zoom)
 * getZoomForHeight(300); // -3 (high altitude — min zoom)
 * getZoomForHeight(181.5); // ~-0.5 (midpoint)
 */
export function getZoomForHeight(y: number): number {
    const { MIN_HEIGHT, MAX_HEIGHT, MAX_ZOOM, MIN_ZOOM } = ZOOM_HEIGHT;

    if (y <= MIN_HEIGHT) { return MAX_ZOOM; }
    if (y >= MAX_HEIGHT) { return MIN_ZOOM; }

    // Linear interpolation: t goes from 0 (ground) to 1 (max altitude)
    const t = (y - MIN_HEIGHT) / (MAX_HEIGHT - MIN_HEIGHT);
    return MAX_ZOOM + t * (MIN_ZOOM - MAX_ZOOM);
}

/** Simple position for movement comparison */
interface SimplePosition {
    x: number;
    z: number;
}

/**
 * Check if a player position has moved beyond a threshold.
 * Used to determine when to update UI or recalculate routes.
 *
 * @param previous - Previous position (if undefined, returns true)
 * @param current - Current position
 * @param threshold - Distance threshold in blocks
 * @returns True if position moved beyond threshold or previous is undefined
 *
 * @example
 * hasPositionMoved({ x: 0, z: 0 }, { x: 5, z: 5 }, 10);  // false (within threshold)
 * hasPositionMoved({ x: 0, z: 0 }, { x: 15, z: 0 }, 10); // true (beyond threshold)
 * hasPositionMoved(undefined, { x: 0, z: 0 }, 10);       // true (no previous)
 */
export function hasPositionMoved(
    previous: Readonly<SimplePosition> | undefined,
    current: Readonly<SimplePosition>,
    threshold: number
): boolean {
    if (!previous) { return true; }
    return Math.abs(previous.x - current.x) > threshold || Math.abs(previous.z - current.z) > threshold;
}
/** A stop the player is standing at, and since when (ms) */
export interface Arrival {
    readonly key: string;
    readonly since: number;
}

/** A point in a world, as the player's position and a stop have it */
interface WorldPoint {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
}

/**
 * How far the player is from a stop, as the arrival check measures it: only
 * in the stop's world (the overworld place of a Nether shop is not at it)
 * @param player - The player's position
 * @param stop - The stop's place
 * @returns Blocks horizontally and vertically; Infinity in another world
 *
 * @example
 * distanceToStop({ x: 0, y: 64, z: 0, world: 'overworld' }, { x: 3, y: 66, z: 4, world: 'overworld' }) // { distance: 5, height: 2 }
 * distanceToStop({ x: 800, y: 64, z: 400, world: 'overworld' }, { x: 100, y: 64, z: 50, world: 'the_nether' }) // Infinity both
 */
export function distanceToStop(player: Readonly<WorldPoint>, stop: Readonly<WorldPoint>): { readonly distance: number; readonly height: number } {
    if (getWorldId(player.world) !== getWorldId(stop.world)) { return { distance: Infinity, height: Infinity }; }
    return { distance: Math.hypot(player.x - stop.x, player.z - stop.z), height: Math.abs(player.y - stop.y) };
}

/**
 * How far up or down the next stop is, when the player must climb or drop to reach it
 * @param player - The player's position
 * @param stop - The stop's place
 * @returns E.g. "▲ 26" (above) or "▼ 12" (below); empty within arrival height or in another world
 *
 * @example
 * describeHeightToStop({ x: 0, y: 38, z: 0, world: 'overworld' }, { x: 0, y: 64, z: 9, world: 'overworld' }) // '▲ 26'
 */
export function describeHeightToStop(player: Readonly<WorldPoint>, stop: Readonly<WorldPoint>): string {
    const { height } = distanceToStop(player, stop);
    if (!Number.isFinite(height) || height < ARRIVAL_DISTANCE) { return ''; }
    return `${stop.y > player.y ? '▲' : '▼'} ${String(Math.round(height))}`;
}

/**
 * Follow the player standing at the next stop: it is reached once they have
 * stayed within {@link ARRIVAL_DISTANCE} of it for {@link ARRIVAL_DWELL_MS};
 * leaving, or another next stop, starts over
 * @param previous - What the last check found
 * @param stop - The next stop: its key, and how far the player is from it (blocks, horizontally and vertically); undefined without one
 * @param now - Current time (ms)
 * @returns The stop the player stands at (undefined when none), and whether it is reached now
 *
 * @example
 * trackArrival(undefined, { key: 'a', distance: 2, height: 0 }, 0)          // { arrival: { key: 'a', since: 0 }, reached: false }
 * trackArrival({ key: 'a', since: 0 }, { key: 'a', distance: 2, height: 0 }, 5000) // { arrival: …, reached: true }
 */
export function trackArrival(
    previous: Arrival | undefined,
    stop: Readonly<{ key: string; distance: number; height: number }> | undefined,
    now: number,
): { readonly arrival: Arrival | undefined; readonly reached: boolean } {
    if (!stop || stop.distance >= ARRIVAL_DISTANCE || stop.height >= ARRIVAL_DISTANCE) { return { arrival: undefined, reached: false }; }
    const arrival = previous?.key === stop.key ? previous : { key: stop.key, since: now };
    return { arrival, reached: now - arrival.since >= ARRIVAL_DWELL_MS };
}

/** A stop's key and how far the player is from it, horizontally and vertically (Infinity in another world) */
export interface StopDistance {
    readonly key: string;
    readonly distance: number;
    readonly height: number;
}

/**
 * Whether the player stands in a stop's arrival area
 * @param stop - How far they are from it
 * @returns True within {@link ARRIVAL_DISTANCE} horizontally and vertically
 */
function isAtStop(stop: Readonly<StopDistance>): boolean {
    return stop.distance < ARRIVAL_DISTANCE && stop.height < ARRIVAL_DISTANCE;
}

/**
 * The stops unticked by hand that stay open while the player stands at them
 * (ADR-050): a stop unticked while the player is in its arrival area is not
 * reached again by standing there until they have been outside it once
 * @param held - Stops held so far
 * @param options - What changed
 * @param options.unticked - Keys of the stops just unticked (on any device)
 * @param options.distanceTo - How far the player is from a stop now; undefined when it isn't on the route
 * @returns The stops held from now on: a held stop the player is outside of (or that left the route) is let go
 *
 * @example
 * holdUntickedStops(new Set(), { unticked: ['a'], distanceTo: () => ({ key: 'a', distance: 3, height: 0 }) }) // Set { 'a' }
 * holdUntickedStops(new Set(['a']), { unticked: [], distanceTo: () => ({ key: 'a', distance: 5, height: 0 }) }) // Set {}
 */
export function holdUntickedStops(
    held: ReadonlySet<string>,
    options: { readonly unticked: readonly string[]; readonly distanceTo: (key: string) => StopDistance | undefined },
): ReadonlySet<string> {
    const candidates = new Set([...held, ...options.unticked]);
    const kept = [...candidates].filter((key) => {
        const stop = options.distanceTo(key);
        return stop !== undefined && isAtStop(stop);
    });
    return kept.length === held.size && kept.every(key => held.has(key)) ? held : new Set(kept);
}

/** At this speed (blocks a second) and faster the time to the next stop is shown */
const MIN_SPEED_FOR_TIME = 2;

/** Seconds in a minute */
const MINUTE_SECONDS = 60;

/** Seconds are rounded to this many */
const TIME_STEP_SECONDS = 5;

/**
 * How long to the next stop at the speed the game reports
 * @param distance - Overworld blocks to the stop (Nether ones count ×8, ADR-008)
 * @param speed - Blocks a second in the player's own world (in the Nether, Nether blocks); undefined when the game doesn't say
 * @param world - The player's world
 * @returns "about 20 s" (to 5 s, at least 5) or "about 3 min"; empty below 2 blocks a second
 *
 * @example
 * describeTimeToStop(600, 30, 'overworld')    // 'about 20 s'
 * describeTimeToStop(4800, 30, 'the_nether')  // 'about 20 s': 30 Nether blocks are 240 overworld ones
 * describeTimeToStop(5000, 30, 'overworld')   // 'about 3 min'
 * describeTimeToStop(600, 1, 'overworld')     // ''
 */
export function describeTimeToStop(distance: number, speed: number | undefined, world: string): string {
    if (speed === undefined || speed < MIN_SPEED_FOR_TIME || !Number.isFinite(distance)) { return ''; }
    const seconds = distance / toOverworldEquivalent(speed, 0, world).x;
    const rounded = Math.max(TIME_STEP_SECONDS, Math.round(seconds / TIME_STEP_SECONDS) * TIME_STEP_SECONDS);
    // 58 s rounds to 60: that is a minute
    if (rounded < MINUTE_SECONDS) { return `about ${String(rounded)} s`; }
    return `about ${String(Math.round(seconds / MINUTE_SECONDS))} min`;
}
