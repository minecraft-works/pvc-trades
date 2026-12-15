/**
 * Lazy entry of the history Worker's live updates (ADR-021): the trend arrows
 * (ADR-029), the new trades (ADR-034) and the items with map art pictures
 * (ADR-049) load as one chunk after the first data load, through
 * app/history-updates.ts.
 *
 * @module app/history-lazy
 */

export { startNewTradeUpdates } from '../history/new-trades-client.js';
export { startTrendUpdates } from '../history/trends-client.js';
export { createMapArtPageLoader } from '../map-art/map-art-page-loader.js';
export { startMapArtMarks } from '../map-art/map-art-rows.js';
