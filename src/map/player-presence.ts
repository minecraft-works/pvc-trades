/**
 * Positions the game mod reports through device sync (ADR-045): fresher and
 * more exact than the map server's player list, so the player feed puts them
 * over it (player-feed.ts). Live navigation and Nearby follow the feed, so
 * they use the mod's position while it reports and the map server's
 * otherwise. Pure apart from the module's small registry.
 *
 * @module map/player-presence
 */

import type { GameReport, Player } from './player-schema.js';

/** A reported position counts for this long after it arrived (the mod reports up to 4 times a second while moving, and every 5 s while standing still) */
export const REPORTED_POSITION_FRESH_MS = 15_000;

/** A position reported by the game mod, with how the player travels and what they look at */
export interface ReportedPosition extends GameReport {
    readonly player: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** `overworld`, `the_nether` or `the_end` */
    readonly world: string;
    readonly yaw?: number | undefined;
    /** When it arrived here (ms since the epoch, this device's clock) */
    readonly at: number;
}

const reported = new Map<string, ReportedPosition>();
const listeners = new Set<() => void>();

/**
 * Take in a position from the game mod
 * @param position - Position and when it arrived
 */
export function reportPosition(position: ReportedPosition): void {
    reported.set(position.player.toLowerCase(), position);
    for (const listener of listeners) { listener(); }
}

/**
 * The game mod says its player left the server: their position no longer
 * counts, so the feed falls back to the map server's at once
 * @param player - Player name (any case)
 */
export function forgetPosition(player: string): void {
    if (!reported.delete(player.toLowerCase())) { return; }
    for (const listener of listeners) { listener(); }
}

/**
 * Listen for reported positions
 * @param listener - Called after each one
 * @returns Function that stops listening
 */
export function onReportedPosition(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/**
 * Whether a fresh position was reported
 * @param now - Current time (ms since the epoch)
 * @returns True when the feed should pass one on
 */
export function hasReportedPositions(now: number = Date.now()): boolean {
    for (const position of reported.values()) {
        if (now - position.at < REPORTED_POSITION_FRESH_MS) { return true; }
    }
    return false;
}

/**
 * Whether the game mod reports this player now: then only the mod ticks off
 * the stops they reach (ADR-050)
 * @param player - Player name (any case)
 * @param now - Current time (ms since the epoch)
 * @returns True while a fresh position of theirs was reported
 */
export function isReportedPlayer(player: string, now: number = Date.now()): boolean {
    const position = reported.get(player.toLowerCase());
    return position !== undefined && now - position.at < REPORTED_POSITION_FRESH_MS;
}

/**
 * A player list with the fresh reported positions over the map server's
 * @param players - The map server's players
 * @param now - Current time (ms since the epoch)
 * @returns Players; a reported player the map server doesn't list is added
 */
export function withReportedPositions(players: readonly Player[], now: number = Date.now()): Player[] {
    const fresh = new Map([...reported].filter(([, position]) => now - position.at < REPORTED_POSITION_FRESH_MS));
    if (fresh.size === 0) { return [...players]; }
    const toPlayer = (base: Player | undefined, position: ReportedPosition): Player => ({
        uuid: base?.uuid ?? `sync:${position.player}`,
        name: base?.name ?? position.player,
        foreign: base?.foreign ?? false,
        position: { x: position.x, y: position.y, z: position.z },
        world: position.world,
        ...(position.yaw === undefined ? base?.rotation && { rotation: base.rotation } : { rotation: { pitch: 0, yaw: position.yaw, roll: 0 } }),
        game: { travel: position.travel, speed: position.speed, look: position.look },
    });
    const merged = players.map((player) => {
        const position = fresh.get(player.name.toLowerCase());
        if (!position) { return player; }
        fresh.delete(player.name.toLowerCase());
        return toPlayer(player, position);
    });
    return [...merged, ...[...fresh.values()].map(position => toPlayer(undefined, position))];
}

/** Forget every reported position (tests, and when sync stops) */
export function clearReportedPositions(): void {
    reported.clear();
    for (const listener of listeners) { listener(); }
}
