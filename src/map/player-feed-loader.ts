/**
 * Loads the page's player feed on demand, with the maps that use it
 * (ADR-021, ADR-027). The shop map and live navigation share the one feed.
 *
 * @module map/player-feed-loader
 */

import { loadOnce } from '../app/load-once.js';
import type { PlayerFeed } from './player-feed.js';

const loadModule = loadOnce(() => import('./player-feed.js'));
let shared: PlayerFeed | undefined;

/**
 * Load the player feed code (once) and get the shared feed.
 * @param pollIntervalMs - Time between polls when the feed falls back to polling (used by the first call)
 * @returns The page's player feed
 */
export async function loadPlayerFeed(pollIntervalMs: number): Promise<PlayerFeed> {
    const { createSharedPlayerFeed } = await loadModule();
    shared ??= createSharedPlayerFeed(pollIntervalMs);
    return shared;
}
