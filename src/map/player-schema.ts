/**
 * The player list of the map server (`players.json`, and the players
 * Worker's stream in the same format): its schema and type. Only the maps
 * and live navigation read it, so it stays out of the initial chunk.
 *
 * @module map/player-schema
 */

import * as v from 'valibot';

import type { PresenceTravel } from '../contracts/limits.js';

const PlayerPositionSchema = v.object({
    x: v.number(),
    y: v.number(),
    z: v.number()
});

const PlayerRotationSchema = v.object({
    pitch: v.number(),
    yaw: v.number(),
    roll: v.number()
});

const PlayerSchema = v.object({
    uuid: v.string(),
    name: v.string(),
    foreign: v.boolean(),
    position: PlayerPositionSchema,
    rotation: v.optional(PlayerRotationSchema),
    world: v.optional(v.string())
});

/** Schema for validating external player API response */
export const PlayersDataSchema = v.object({
    players: v.array(PlayerSchema)
});

/**
 * Player's look direction.
 * pitch: vertical (-90 to 90), yaw: horizontal heading, roll: usually 0
 */
export type Player = v.InferOutput<typeof PlayerSchema> & {
    /** Set when the position comes from the game mod (map/player-presence.ts), not the map server */
    readonly game?: GameReport;
};

/** What the game mod says about its player besides the position (docs/sync-protocol.md `presence`) */
export interface GameReport {
    /** How they move; undefined when unknown */
    readonly travel?: PresenceTravel | undefined;
    /** Horizontal blocks a second in their own world (in the Nether, Nether blocks) */
    readonly speed?: number | undefined;
    /** The shop place they look at in the game */
    readonly look?: ShopPlace | undefined;
}

/** A shop's block and world, as the shop feed gives them */
export interface ShopPlace {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
}
