/**
 * Loads the page's player feed on demand, with the maps that use it
 * (ADR-021, ADR-027). The shop map and live navigation share the one feed.
 *
 * @module map/player-feed-loader
 */

import type { PlayerFeed } from './player-feed.js';

/**
 * Load the player feed code and get the shared feed.
 * @param pollIntervalMs - Time between polls when the feed falls back to polling (used by the first call)
 * @returns The page's player feed
 */
export async function loadPlayerFeed(pollIntervalMs: number): Promise<PlayerFeed> {
    const { getSharedPlayerFeed } = await import('./player-feed.js');
    return getSharedPlayerFeed(pollIntervalMs);
}
