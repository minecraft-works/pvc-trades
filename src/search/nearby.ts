/**
 * The Nearby filter and the distance origin (ADR-041): only shops within a
 * radius of spawn or of the player named for live navigation, and the point
 * the Dist column and the distance sort measure from while it is on. Pure
 * helpers for the radius check and the URL value, which the first render
 * needs; resolving "me" and the words for it load on demand (nearby-origin.ts).
 *
 * @module search/nearby
 */

import { NEARBY } from '../constants.js';
import { calculateRouteDistance } from '../routing/route-optimizer.js';

/** Where Nearby measures from: spawn (0, 0) or the player's own position */
export type NearbyOrigin = 'spawn' | 'me';

/** Only shops within `radius` overworld blocks of the origin */
export interface NearbyFilter {
    readonly radius: number;
    readonly origin: NearbyOrigin;
}

/** A position of the player, in their world's own coordinates */
export interface KnownPosition {
    readonly x: number;
    readonly z: number;
    readonly world: string;
    /** When it was seen (ms since the epoch) */
    readonly at: number;
}

/** Whether the player's live position is known: not looked for, looking, on the server, or not */
export type PositionStatus = 'idle' | 'locating' | 'online' | 'offline';

/** What is known about the player whose position "me" is */
export interface MyPosition {
    /** Name entered for live navigation; empty when none */
    readonly name: string;
    readonly status: PositionStatus;
    /** Live position while online */
    readonly live: KnownPosition | undefined;
    /** Where they were last seen, from an earlier visit too */
    readonly last: KnownPosition | undefined;
}

/**
 * The point distances are measured from. `spawn` also stands in for "me"
 * while the player's position is unknown (`fallback` says why).
 */
export interface DistanceOrigin {
    readonly x: number;
    readonly z: number;
    readonly world: string;
    readonly kind: 'spawn' | 'live' | 'last';
    /** Why "me" fell back: no name entered, not found yet, or not on the server */
    readonly fallback?: 'no-name' | 'locating' | 'offline';
}

/** Spawn: the overworld's 0, 0 */
export const SPAWN_ORIGIN: DistanceOrigin = { x: 0, z: 0, world: 'overworld', kind: 'spawn' };

/**
 * Distance from the origin, in overworld blocks (Nether coordinates ×8, ADR-008)
 * @param origin - Where to measure from
 * @param location - A shop or player
 * @param location.x - X coordinate
 * @param location.z - Z coordinate
 * @param location.world - World name
 * @returns Horizontal distance
 */
export function distanceFrom(origin: Readonly<DistanceOrigin>, location: Readonly<{ x: number; z: number; world: string }>): number {
    return calculateRouteDistance(origin.x, origin.z, origin.world, location.x, location.z, location.world);
}

/**
 * A radius in few characters
 * @param radius - Blocks
 * @returns E.g. "250", "1k", "2.5k"
 */
export function formatRadius(radius: number): string {
    return radius >= 1000 ? `${String(radius / 1000)}k` : String(radius);
}

/**
 * The filter as a URL value
 * @param filter - Nearby filter
 * @returns E.g. "me-1000"
 */
export function toNearbyValue(filter: NearbyFilter): string {
    return `${filter.origin}-${String(filter.radius)}`;
}

/**
 * Read the filter from its URL value
 * @param value - E.g. "me-1000" or "spawn-500"; anything else is no filter
 * @returns The filter, or undefined
 */
export function readNearbyValue(value: string | null | undefined): NearbyFilter | undefined {
    const groups = /^(?<origin>me|spawn)-(?<radius>\d{1,6})$/.exec(value?.trim().toLowerCase() ?? '')?.groups;
    const radius = Number(groups?.['radius']);
    if (!groups || radius <= 0 || radius > NEARBY.MAX_RADIUS) { return undefined; }
    return { radius, origin: groups['origin'] === 'me' ? 'me' : 'spawn' };
}

/** The pill and tooltip texts of the filter */
export interface NearbyDescription {
    /** After "within", e.g. "1k of me" */
    readonly label: string;
    /** What the distances are measured from, for tooltips */
    readonly title: string;
}
