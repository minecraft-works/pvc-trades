/**
 * Value schemas the contracts share (ADR-051): numbers, names, worlds,
 * blocks and picture hashes as the game mod and the Workers send them.
 *
 * @module contracts/primitives
 */

import * as v from 'valibot';

/** A whole number */
export const Integer = v.pipe(v.number(), v.safeInteger());

/** A position on an axis, not necessarily whole */
export const Coordinate = v.pipe(v.number(), v.finite());

/** A whole number from 0 */
export const Count = v.pipe(Integer, v.minValue(0));

/** A name of up to 64 characters */
export const Name64 = v.pipe(v.string(), v.maxLength(64));

/** A name of up to 128 characters */
export const Name128 = v.pipe(v.string(), v.maxLength(128));

/** The worlds, as the protocol names them */
export const WORLD_IDS = ['overworld', 'the_nether', 'the_end'] as const;

/** A world of {@link WORLD_IDS} */
export type WorldId = (typeof WORLD_IDS)[number];

/** Farthest block from 0 in x and z (the world border) */
const WORLD_BORDER = 30_000_000;

/** A block's x or z */
export const BlockXZ = v.pipe(Integer, v.minValue(-WORLD_BORDER), v.maxValue(WORLD_BORDER));

/** A block's height */
export const BlockY = v.pipe(Integer, v.minValue(-64), v.maxValue(320));

/** A map art picture's SHA-256, lowercase hex */
export const PictureHash = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/u));
