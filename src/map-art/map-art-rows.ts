/**
 * Map art on the page once the history Worker's updates load (ADR-049): marks
 * the rows of map art that has pictures players sent from the game
 * (map-art-marks.ts), and turns on the header's Map Art gallery button.
 * Lazy, with the history updates (app/history-lazy.ts).
 *
 * @module map-art/map-art-rows
 */

import type { App } from '../app/app.js';
import { toastLoadFailure } from '../rendering/toast.js';
import { loadMapArtLookup } from './map-art-client.js';
import { findMapArt } from './map-art-index.js';
import { setMapArtCheck } from './map-art-marks.js';

/**
 * Turn on the Map Art gallery's button; the gallery loads on its first click
 * @param app - The app's handlers
 */
function enableGallery(app: App): void {
    const button = document.querySelector<HTMLButtonElement>('#open-map-art');
    if (!button?.disabled) { return; }
    button.disabled = false;
    button.addEventListener('click', () => {
        import('./map-art-gallery.js').then(({ openMapArtGallery }) => { openMapArtGallery(app); }).catch(toastLoadFailure('the map art'));
    });
}

/**
 * Turn on the gallery, then load the map art index once and mark the rows that have pictures
 * @param app - The app's handlers
 * @param baseUrl - The history Worker (`historyUrl`)
 */
export async function startMapArtMarks(app: App, baseUrl: string): Promise<void> {
    enableGallery(app);
    const lookup = await loadMapArtLookup(baseUrl);
    if (!lookup?.size) { return; }
    setMapArtCheck(trade => findMapArt(lookup, trade) !== undefined);
    app.renderer.refreshRows();
}
