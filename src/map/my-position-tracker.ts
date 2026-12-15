/**
 * Follows "me" in the page's player feed (ADR-027) for the Nearby filter
 * (ADR-043): finds the named player in each player list and hands their
 * position on, throttled. The stream sends a list whenever anyone moves,
 * about once a second; every handed-on position re-runs the search, so a
 * position is only passed on when it moved at least `minMoveBlocks` and at
 * most once per `updateMs` (the latest one follows when that time is up).
 * Joining, leaving, changing worlds and the game mod starting or stopping to
 * report the player are passed on at once; a player in
 * the End counts as having no position (ADR-043). Loaded on
 * demand with the player feed, never with the maps or Leaflet.
 *
 * @module map/my-position-tracker
 */

import { calculateRouteDistance } from '../routing/route-distance.js';
import { isEndWorld, type KnownPosition } from '../search/nearby.js';
import { getSharedPlayerFeed, type PlayerFeed } from './player-feed.js';
import type { Player } from './player-schema.js';
import { getPlayerWorld } from './players.js';

/** Throttle of the handed-on positions */
export interface PositionThrottle {
    /** Least time between two positions */
    readonly updateMs: number;
    /** Least movement, in overworld blocks, worth a new position */
    readonly minMoveBlocks: number;
}

/** What the tracker reports */
export interface MyPositionSink {
    readonly online: (position: KnownPosition) => void;
    /** The player is in the End: no position there is any use as an origin */
    readonly inEnd: () => void;
    readonly offline: () => void;
}

/** Options for {@link createMyPositionTracker} */
export interface MyPositionTrackerOptions {
    readonly feed: PlayerFeed;
    /** The player to follow (case-insensitive); empty for none */
    readonly getName: () => string;
    readonly sink: MyPositionSink;
    readonly throttle: PositionThrottle;
    /** Clock (ms since the epoch), for tests */
    readonly now?: () => number;
}

/** Public API */
export interface MyPositionTracker {
    /** The name changed: look for the new one in the latest list */
    readonly nameChanged: () => void;
    /** Stop following the feed */
    readonly stop: () => void;
}

/**
 * When to hand on a new position
 * @param previous - The last position handed on, if any
 * @param next - The position just received
 * @param elapsedMs - Time since `previous` was handed on
 * @param throttle - Least time and movement
 * @returns "now", "later" (when the time is up) or "skip" (it barely moved)
 */
export function decidePositionUpdate(previous: KnownPosition | undefined, next: KnownPosition, elapsedMs: number, throttle: PositionThrottle): 'now' | 'later' | 'skip' {
    // A change of world, or of where the position comes from (the game mod or the map server), shows at once
    if (previous?.world !== next.world || previous.inGame !== next.inGame) { return 'now'; }
    const moved = calculateRouteDistance(previous.x, previous.z, previous.world, next.x, next.z, next.world);
    if (moved < throttle.minMoveBlocks) { return 'skip'; }
    return elapsedMs >= throttle.updateMs ? 'now' : 'later';
}

/**
 * The named player in a list, as a position
 * @param players - Players online
 * @param name - Player to find (case-insensitive)
 * @param at - Time of the list
 * @returns Their position, or undefined when they are not online
 */
export function findPlayerPosition(players: readonly Player[], name: string, at: number): KnownPosition | undefined {
    const wanted = name.trim().toLowerCase();
    const player = wanted ? players.find(candidate => candidate.name.toLowerCase() === wanted) : undefined;
    if (!player) { return undefined; }
    return { x: player.position.x, z: player.position.z, world: getPlayerWorld(player), at, ...(player.game && { inGame: true }) };
}

/**
 * Follow the named player in the feed until stopped.
 * @param options - Feed, name, where positions go and the throttle
 * @returns Tracker controls
 */
export function createMyPositionTracker(options: MyPositionTrackerOptions): MyPositionTracker {
    const { sink, throttle } = options;
    const now = options.now ?? Date.now;
    let latest: readonly Player[] | undefined;
    let handedOn: KnownPosition | undefined;
    let handedOnAt = 0;
    /** What the tracker last told its sink */
    type ReportedState = 'online' | 'in-end' | 'offline';
    /** What the sink heard last; undefined before the first list (or after a new name) */
    let reported: ReportedState | undefined;
    let pending: KnownPosition | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function handOn(position: KnownPosition): void {
        clearTimeout(timer);
        timer = undefined;
        pending = undefined;
        handedOn = position;
        handedOnAt = now();
        reported = 'online';
        sink.online(position);
    }

    /**
     * Report a state without a usable position, once, dropping a position still waiting
     * @param state - Not on the server, or in the End
     */
    function reportNoPosition(state: 'in-end' | 'offline'): void {
        clearTimeout(timer);
        timer = undefined;
        pending = undefined;
        handedOn = undefined;
        if (reported === state) { return; }
        reported = state;
        if (state === 'in-end') { sink.inEnd(); } else { sink.offline(); }
    }

    function evaluate(): void {
        if (!latest) { return; }
        const position = findPlayerPosition(latest, options.getName(), now());
        if (!position || isEndWorld(position.world)) {
            reportNoPosition(position ? 'in-end' : 'offline');
            return;
        }
        const elapsed = now() - handedOnAt;
        const decision = reported === 'online' ? decidePositionUpdate(handedOn, position, elapsed, throttle) : 'now';
        if (decision === 'now') {
            handOn(position);
        } else if (decision === 'later') {
            pending = position;
            timer ??= setTimeout(() => {
                timer = undefined;
                if (pending) { handOn(pending); }
            }, throttle.updateMs - elapsed);
        }
    }

    const unsubscribe = options.feed.subscribe((players) => {
        latest = players;
        evaluate();
    });

    return {
        nameChanged: () => {
            reported = undefined;
            handedOn = undefined;
            evaluate();
        },
        stop: () => {
            clearTimeout(timer);
            unsubscribe();
        },
    };
}

/**
 * Follow the named player in the page's shared player feed
 * @param pollIntervalMs - Time between polls when the feed falls back to polling
 * @param options - Name, where positions go and the throttle
 * @returns Tracker controls
 */
export function trackMyPosition(pollIntervalMs: number, options: Omit<MyPositionTrackerOptions, 'feed' | 'now'>): MyPositionTracker {
    return createMyPositionTracker({ ...options, feed: getSharedPlayerFeed(pollIntervalMs) });
}
