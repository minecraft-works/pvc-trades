/**
 * What the results map shows (ADR-043): the shops of the results on the
 * page, their best deals, and the Nearby circle while that filter is on. In
 * the maps chunk (app/maps-lazy.ts), so the grouping loads with the map.
 *
 * @module app/results-map-view
 */

import { RESULTS_MAP } from '../constants/thresholds.js';
import { aggregateResultShops, type ShopPosition } from '../map/result-shops.js';
import type { ResultsMapView } from '../map/results-map.js';
import { describeRecentSearch } from '../search/recent-searches.js';
import { searchScopeStore } from '../stores/index.js';
import type { App } from './app.js';
import { getElement, SEARCH_GIVE_ID, SEARCH_WANT_ID } from './dom.js';
import { getDistanceOrigin } from './nearby-setup.js';

/**
 * A search field's text as typed
 * @param id - Input id
 * @returns The trimmed text
 */
function searchTerm(id: string): string {
    return getElement<HTMLInputElement>(id).value.trim();
}

/**
 * The results map's view of the results shown now
 * @param app - The app's handlers
 * @param focus - The shop the map opens on, if any (a clicked row's)
 * @returns The search, shops, Deal % lookup, the Nearby circle and the focused shop
 */
export function getResultsMapView(app: App, focus?: ShopPosition): ResultsMapView {
    const getDeviation = app.dataLoader.getDeviation();
    const { shops, total, focused } = aggregateResultShops(app.renderer.getResults(), getDeviation, RESULTS_MAP.MAX_SHOPS, focus);
    const scope = searchScopeStore.get();
    const search = describeRecentSearch({ buy: searchTerm(SEARCH_WANT_ID), pay: searchTerm(SEARCH_GIVE_ID), scope }).label;
    const { nearby } = scope;
    return { search, shops, total, getDeviation, focused, nearby: nearby && { origin: getDistanceOrigin(), radius: nearby.radius } };
}
