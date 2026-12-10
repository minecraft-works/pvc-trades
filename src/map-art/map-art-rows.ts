/**
 * Marks the rows of map art that has pictures players sent from the game
 * (ADR-049): loads the map art index and installs the rows' check
 * (map-art-marks.ts). Lazy, with the history updates (app/history-lazy.ts).
 *
 * @module map-art/map-art-rows
 */

import { loadMapArtLookup } from './map-art-client.js';
import { findMapArt } from './map-art-index.js';
import { setMapArtCheck } from './map-art-marks.js';

/**
 * Load the map art index once and mark the rows that have pictures
 * @param baseUrl - The history Worker (`historyUrl`)
 * @param onChange - Renders the rows again, once some have pictures
 */
export async function startMapArtMarks(baseUrl: string, onChange: () => void): Promise<void> {
    const lookup = await loadMapArtLookup(baseUrl);
    if (!lookup?.size) { return; }
    setMapArtCheck(trade => findMapArt(lookup, trade) !== undefined);
    onChange();
}
