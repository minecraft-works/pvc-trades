/**
 * Ticking off the stops of live navigation (ADR-050): the next stop is
 * reached after the player stood at it for ARRIVAL_DWELL_MS, while the map
 * server gives the position (with the game mod reporting, only the mod ticks
 * stops off). A stop unticked by hand while the player stands at it stays
 * open until they have left it once.
 *
 * @module navigation/nav-arrival
 */

import { ARRIVAL_DWELL_MS } from '../contracts/route.js';
import { isReportedPlayer } from '../map/player-presence.js';
import { type Arrival, distanceToStop, holdUntickedStops, type StopDistance, trackArrival } from '../routing/navigation-helpers.js';
import type { RouteStop } from '../routing/route-stop.js';
import { getTradeKey } from '../trade-key.js';
import type { NavState } from './nav-state.js';

/** Dependencies of {@link createNavArrival} */
export interface NavArrivalDeps {
    navigationStore: {
        playerPosition: { x: number; y: number; z: number; world: string } | undefined;
        /** The navigating player's name */
        playerName: string;
    };
    routeProgress: {
        progress: { completedKeys: Set<string> };
        markStopComplete: (key: string) => void;
        /** Called after every change of the completed stops, on any device */
        onProgressChange: (listener: () => void) => void;
    };
    /** Every stop of the cart, completed ones included */
    getAllCartStops: () => RouteStop[];
}

/** Public API */
export interface NavArrival {
    /** Check whether the player reached the next stop (after each position, and when the dwell is up) */
    checkAutoAdvance: () => void;
}

/**
 * Follow the player's arrival at the next stop
 * @param state - Shared navigation state (the route and the map)
 * @param deps - Position, progress and the cart's stops
 * @param onReached - A stop was ticked off: redraw the route
 * @returns Arrival controls
 */
export function createNavArrival(state: NavState, deps: NavArrivalDeps, onReached: () => void): NavArrival {
    const { navigationStore, routeProgress } = deps;
    /** The next stop the player stands at, and since when */
    let arrival: Arrival | undefined;
    /** Checks again once the player has stood long enough: the feed sends nothing while they stand still */
    let dwellTimer: ReturnType<typeof setTimeout> | undefined;
    /** Stops unticked while the player stood at them: not reached again before they leave */
    let held: ReadonlySet<string> = new Set();
    let completedBefore = new Set(routeProgress.progress.completedKeys);

    function distanceTo(key: string): StopDistance | undefined {
        const playerPos = navigationStore.playerPosition;
        const stop = deps.getAllCartStops().find(candidate => candidate.cartItem && getTradeKey(candidate.cartItem.trade) === key);
        return playerPos && stop ? { key, ...distanceToStop(playerPos, stop) } : undefined;
    }

    routeProgress.onProgressChange(() => {
        const completed = routeProgress.progress.completedKeys;
        const unticked = [...completedBefore].filter(key => !completed.has(key));
        completedBefore = new Set(completed);
        if (unticked.length > 0) { held = holdUntickedStops(held, { unticked, distanceTo }); }
    });

    /**
     * The next stop and how far the player is from it
     * @returns Its key and distances, or undefined without a position or an open stop
     */
    function nextStopDistance(): StopDistance | undefined {
        const playerPos = navigationStore.playerPosition;
        if (!playerPos || !state.map) { return undefined; }
        const stop = state.currentRoute.find(candidate =>
            candidate.cartItem && !routeProgress.progress.completedKeys.has(getTradeKey(candidate.cartItem.trade)),
        );
        if (!stop?.cartItem) { return undefined; }
        return { key: getTradeKey(stop.cartItem.trade), ...distanceToStop(playerPos, stop) };
    }

    function checkAutoAdvance(): void {
        held = holdUntickedStops(held, { unticked: [], distanceTo });
        const next = nextStopDistance();
        // While the game mod reports the player, only the mod ticks stops off (ADR-050)
        const tracked = isReportedPlayer(navigationStore.playerName) || (next !== undefined && held.has(next.key))
            ? { arrival: undefined, reached: false }
            : trackArrival(arrival, next, Date.now());
        const started = tracked.arrival !== undefined && tracked.arrival !== arrival;
        arrival = tracked.arrival;
        if (started || !arrival) {
            clearTimeout(dwellTimer);
            dwellTimer = arrival ? setTimeout(checkAutoAdvance, ARRIVAL_DWELL_MS) : undefined;
        }
        if (!tracked.reached || !arrival) { return; }

        routeProgress.markStopComplete(arrival.key);
        arrival = undefined;
        onReached();
    }

    return { checkAutoAdvance };
}
