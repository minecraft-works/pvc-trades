/**
 * Player position fetching and world detection utilities.
 * @module map/players
 */

import { WORLDS } from '../constants.js';
import type { Player } from '../types.js';
import { PlayersDataSchema } from '../types.js';
import { getWorldId } from './map-math.js';

/** API endpoint for player positions (the players Worker unless overridden for local dev) */
const PLAYERS_API_URL = import.meta.env.VITE_PLAYERS_URL ?? 'https://pvc-players.minecraft-works.workers.dev';

/** Server-Sent Events stream of player positions (ADR-027) */
export const PLAYERS_STREAM_URL = `${PLAYERS_API_URL}/stream`;

/** Timeout for player fetch requests in milliseconds */
export const PLAYER_FETCH_TIMEOUT_MS = 3000;

/**
 * Determine which world a player is in.
 * Uses the `world` field if available, otherwise falls back to `foreign` flag.
 * `foreign: true` means the player is in the nether (different server in linked network).
 * 
 * @param player - The player object from the API
 * @returns Normalized world ID ('overworld' | 'the_nether' | 'the_end')
 */
export function getPlayerWorld(player: Player): string {
    if (player.world) {
        return getWorldId(player.world);
    }
    // Fallback: foreign=true means nether, false means overworld
    return player.foreign ? WORLDS.NETHER : WORLDS.OVERWORLD;
}

/**
 * Fetch player positions from API.
 * Returns empty array if fetch fails (graceful degradation - no dots shown).
 * 
 * @param signal - Aborts the request (default: a {@link PLAYER_FETCH_TIMEOUT_MS} timeout)
 * @returns Promise resolving to array of Player objects
 */
export async function fetchPlayers(signal: AbortSignal = AbortSignal.timeout(PLAYER_FETCH_TIMEOUT_MS)): Promise<Player[]> {
    try {
        const response = await fetch(PLAYERS_API_URL, { signal });
        if (response.ok) {
            const json: unknown = await response.json();
            const parsed = PlayersDataSchema.safeParse(json);
            if (parsed.success) {
                return parsed.data.players;
            }
        }
    } catch (error) {
        // A poll stopped on purpose (dialog closed, navigation ended) is not a failure
        const stopped = error instanceof DOMException && error.name === 'AbortError';
        if (!stopped) { console.warn('Failed to fetch players:', error); }
    }
    // Return empty on failure - no dots shown
    return [];
}

/**
 * Filter players to those in a specific world.
 * 
 * @param players - Array of all players
 * @param worldId - Target world ID to filter for
 * @returns Players that are in the specified world
 */
export function filterPlayersByWorld(players: Player[], worldId: string): Player[] {
    return players.filter(p => getPlayerWorld(p) === worldId);
}
