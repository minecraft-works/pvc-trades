/**
 * The player list of the map server (`players.json`, and the players
 * Worker's stream in the same format): its schema and type. Only the maps
 * and live navigation read it, so it stays out of the initial chunk.
 *
 * @module map/player-schema
 */

import * as v from 'valibot';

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
export type Player = v.InferOutput<typeof PlayerSchema>;
