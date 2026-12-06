/**
 * What the results map shows (ADR-041): the shops of the results on the
 * page, their best deals, and the Nearby circle while that filter is on. In
 * the maps chunk (app/maps-lazy.ts), so the grouping loads with the map.
 *
 * @module app/results-map-view
 */

import { RESULTS_MAP } from '../constants.js';
import { aggregateResultShops } from '../map/result-shops.js';
import type { ResultsMapView } from '../map/results-map.js';
import { searchScopeStore } from '../stores/index.js';
import type { App } from './app.js';
import { getDistanceOrigin } from './nearby-setup.js';

/**
 * The results map's view of the results shown now
 * @param app - The app's handlers
 * @returns Shops, Deal % lookup and the Nearby circle
 */
export function getResultsMapView(app: App): ResultsMapView {
    const getDeviation = app.dataLoader.getDeviation();
    const { shops, total } = aggregateResultShops(app.renderer.getResults(), getDeviation, RESULTS_MAP.MAX_SHOPS);
    const { nearby } = searchScopeStore.get();
    return { shops, total, getDeviation, nearby: nearby && { origin: getDistanceOrigin(), radius: nearby.radius } };
}
