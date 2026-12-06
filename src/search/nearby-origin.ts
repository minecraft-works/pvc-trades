/**
 * Where "me" is for the Nearby filter (ADR-041), and the words for it: the
 * live position, where the player was last seen, or spawn, and why. Pure;
 * loaded on demand with the rest of Nearby (app/nearby-runtime.ts).
 *
 * @module search/nearby-origin
 */

import { type DistanceOrigin, formatRadius, type MyPosition, type NearbyDescription, type NearbyFilter, SPAWN_ORIGIN } from './nearby.js';

/**
 * The point the distances are measured from
 * @param filter - The Nearby filter, if on
 * @param me - What is known about the player
 * @returns Spawn without the filter or for "spawn"; for "me" the live position, else where they were last seen, else spawn
 *
 * @example
 * resolveDistanceOrigin({ radius: 1000, origin: 'me' }, { name: 'Steve', status: 'online', live, last: undefined }) // live, kind 'live'
 */
export function resolveDistanceOrigin(filter: NearbyFilter | undefined, me: MyPosition): DistanceOrigin {
    if (filter?.origin !== 'me') { return SPAWN_ORIGIN; }
    if (!me.name) { return { ...SPAWN_ORIGIN, fallback: 'no-name' }; }
    if (me.status === 'online' && me.live) { return { x: me.live.x, z: me.live.z, world: me.live.world, kind: 'live' }; }
    const fallback = me.status === 'offline' ? 'offline' : 'locating';
    if (me.last) { return { x: me.last.x, z: me.last.z, world: me.last.world, kind: 'last', fallback }; }
    return { ...SPAWN_ORIGIN, fallback };
}

/**
 * The words for the origin, as the pill and the Dist header use them
 * @param origin - Resolved origin
 * @param name - The player's name, if any
 * @returns E.g. "Steve (live)"
 */
function describeOrigin(origin: Readonly<DistanceOrigin>, name: string): string {
    if (origin.fallback === 'no-name') { return 'spawn (0, 0): enter your player name to measure from you'; }
    if (origin.fallback === 'offline') {
        return origin.kind === 'last'
            ? `where ${name} was last seen (${String(Math.round(origin.x))}, ${String(Math.round(origin.z))}); ${name} is not online`
            : `spawn (0, 0): ${name} is not online`;
    }
    if (origin.fallback === 'locating') {
        return origin.kind === 'last' ? `where ${name} was last seen, while looking for them` : `spawn (0, 0), while looking for ${name}`;
    }
    return origin.kind === 'spawn' ? 'spawn (0, 0)' : `${name} (live)`;
}

/**
 * The Dist column's tooltip
 * @param origin - Resolved origin
 * @param name - The player's name, if any
 * @returns E.g. "Overworld distance from Steve (live) (Nether shops: their coordinates ×8)"
 */
export function describeDistanceColumn(origin: Readonly<DistanceOrigin>, name: string): string {
    return `Overworld distance from ${describeOrigin(origin, name)} (Nether shops: their coordinates ×8)`;
}

/**
 * The pill text and tooltip of the filter
 * @param filter - Nearby filter
 * @param origin - Resolved origin
 * @param name - The player's name, if any
 * @returns E.g. label "1k of me", or "1k of me (offline)" from the last position
 */
export function describeNearby(filter: NearbyFilter, origin: Readonly<DistanceOrigin>, name: string): NearbyDescription {
    const radius = formatRadius(filter.radius);
    let place = 'spawn';
    if (origin.kind === 'live' || (origin.kind === 'spawn' && origin.fallback === 'locating')) { place = 'me'; }
    if (origin.kind === 'last') { place = origin.fallback === 'offline' ? 'me (offline)' : 'me'; }
    return {
        label: `${radius} of ${place}`,
        title: `Within ${filter.radius.toLocaleString()} blocks of ${describeOrigin(origin, name)}`,
    };
}
