/**
 * The one lazy entry of the maps (ADR-021): the shop map dialog (also the
 * results map) and live navigation. They share most of their code (tiles, player markers and the
 * player positions), so they are a single chunk, loaded when a map opens,
 * navigation starts or the Route tab shows, and prefetched after the first
 * data load. Like app/share-lazy.ts, it only re-exports.
 *
 * @module app/maps-lazy
 */

export { createShopMapDialogHandler } from '../map/index.js';
export { summarizeOwner, summarizeShopAt } from '../search/shop-summary.js';
export { createModalMapHistory } from './modal-map-history.js';
export { createNavigationHandlers } from './navigation-handlers.js';
export { getResultsMapView, loadLayerItems } from './results-map-view.js';
