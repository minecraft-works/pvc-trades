/**
 * When a route's stop counts as reached (ADR-050), the same on the website
 * and in the game mod (ADR-051: docs/contracts/constants.json).
 *
 * @module contracts/route
 */

/** Closer than this many blocks to a stop, horizontally and vertically, the player is at it (exactly this far is not) */
export const ARRIVAL_DISTANCE = 4;

/** The player must stay at a stop this long (ms) before it counts as reached, so walking past doesn't tick it off */
export const ARRIVAL_DWELL_MS = 5000;
