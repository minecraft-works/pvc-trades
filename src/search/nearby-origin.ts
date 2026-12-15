/**
 * Where "me" is for the Nearby filter (ADR-043), and the words for it: the
 * live position, where the player was last seen, or spawn, and why. Pure;
 * loaded on demand with the rest of Nearby (app/nearby-runtime.ts).
 *
 * @module search/nearby-origin
 */

import {
    type DistanceOrigin, formatRadius, isEndWorld, type MyPosition, type NearbyDescription, type NearbyFilter, type OriginFallback, SPAWN_ORIGIN,
} from './nearby.js';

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
    // An End position is never an origin: no portal maps it to overworld coordinates
    const live = me.live && !isEndWorld(me.live.world) ? me.live : undefined;
    const last = me.last && !isEndWorld(me.last.world) ? me.last : undefined;
    if (me.status === 'online' && live) { return { x: live.x, z: live.z, world: live.world, kind: 'live', ...(live.inGame === true && { inGame: true }) }; }
    const fallback = fallbackOf(me);
    if (last) { return { x: last.x, z: last.z, world: last.world, kind: 'last', fallback }; }
    return { ...SPAWN_ORIGIN, fallback };
}

/**
 * Why "me" has no live origin
 * @param me - What is known about the player
 * @returns In the End, not on the server, or still looked for
 */
function fallbackOf(me: MyPosition): OriginFallback {
    if (me.status === 'in-end' || (me.status === 'online' && me.live !== undefined)) { return 'in-end'; }
    return me.status === 'offline' ? 'offline' : 'locating';
}

/**
 * The words for the origin, as the pill and the Dist header use them
 * @param origin - Resolved origin
 * @param name - The player's name, if any
 * @returns E.g. "Steve (live)" (the map server), "Steve (in game)" (the game mod)
 */
function describeOrigin(origin: Readonly<DistanceOrigin>, name: string): string {
    if (origin.fallback === 'no-name') { return 'spawn (0, 0): enter your player name to measure from you'; }
    if (origin.fallback === 'offline' || origin.fallback === 'in-end') {
        const why = origin.fallback === 'offline' ? 'is not online' : 'is in the End';
        return origin.kind === 'last'
            ? `where ${name} was last seen (${String(Math.round(origin.x))}, ${String(Math.round(origin.z))}); ${name} ${why}`
            : `spawn (0, 0): ${name} ${why}`;
    }
    if (origin.fallback === 'locating') {
        return origin.kind === 'last' ? `where ${name} was last seen, while looking for them` : `spawn (0, 0), while looking for ${name}`;
    }
    if (origin.kind === 'spawn') { return 'spawn (0, 0)'; }
    return origin.inGame ? `${name} (in game)` : `${name} (live)`;
}

/**
 * The Dist column's tooltip
 * @param origin - Resolved origin
 * @param name - The player's name, if any
 * @returns E.g. "Overworld distance from Steve (live) (Nether shops: their coordinates ×8)"
 */
export function describeDistanceColumn(origin: Readonly<DistanceOrigin>, name: string): string {
    return `Overworld distance from ${describeOrigin(origin, name)} (Nether shops: their coordinates ×8; End shops: from the End's 0, 0)`;
}

/** The pill's words for "me" measured from where the player was last seen, by why */
const LAST_SEEN_PLACES: Readonly<Partial<Record<OriginFallback, string>>> = {
    'offline': 'me (offline)',
    'in-end': 'me (in the End)',
};

/**
 * The pill text and tooltip of the filter
 * @param filter - Nearby filter
 * @param origin - Resolved origin
 * @param name - The player's name, if any
 * @returns E.g. label "1k of me", or "1k of me (offline)" / "1k of me (in the End)" from the last position
 */
export function describeNearby(filter: NearbyFilter, origin: Readonly<DistanceOrigin>, name: string): NearbyDescription {
    const radius = formatRadius(filter.radius);
    let place = 'spawn';
    if (origin.kind === 'live' || (origin.kind === 'spawn' && origin.fallback === 'locating')) { place = 'me'; }
    if (origin.kind === 'last') { place = LAST_SEEN_PLACES[origin.fallback ?? 'locating'] ?? 'me'; }
    return {
        label: `${radius} of ${place}`,
        title: `Within ${filter.radius.toLocaleString()} blocks of ${describeOrigin(origin, name)}`,
    };
}
