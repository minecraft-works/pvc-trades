/**
 * What the results map shows (ADR-043): the shops of the results on the
 * page, their best deals, the Nearby circle while that filter is on, and the
 * Map view's layers (ADR-058 §2a): players and shops, each on or off, and
 * the gallery views' items (Collectables, Art) in the search's shops, placed
 * in the world, or both. In the maps chunk (app/maps-lazy.ts), so the
 * grouping loads with the map.
 *
 * @module app/results-map-view
 */

import { RESULTS_MAP } from '../constants/thresholds.js';
import { galleriesOn } from '../map/map-layers.js';
import { aggregateResultShops, type ResultShop, type ShopPosition, toPlacedShop } from '../map/result-shops.js';
import type { ResultsMapView } from '../map/results-map.js';
import { toastLoadFailure } from '../rendering/toast.js';
import { describeRecentSearch } from '../search/recent-searches.js';
import { searchScopeStore } from '../stores/index.js';
import { mapLayersStore } from '../stores/map-layers-store.js';
import type { App } from './app.js';
import { getElement, SEARCH_GIVE_ID, SEARCH_WANT_ID } from './dom.js';
import { getDistanceOrigin } from './nearby-setup.js';

/** The gallery layers' items for the search, as last loaded */
let layerItems: readonly ResultShop[] = [];

/** Counts the loads of the layers' items: only the latest draws */
let loads = 0;

/**
 * A search field's text as typed
 * @param id - Input id
 * @returns The trimmed text
 */
function searchTerm(id: string): string {
    return getElement<HTMLInputElement>(id).value.trim();
}

/**
 * Load the items of the gallery layers that are on, for the search now: the
 * map draws once they are in. A layer whose code or data can't be had is
 * told and shows nothing; the next drawing tries it again
 * @param app - The app's handlers
 * @returns Whether this is still the latest load (an earlier one draws nothing)
 */
export async function loadLayerItems(app: App): Promise<boolean> {
    const load = ++loads;
    const sources = app.views.mapLayers();
    const on = galleriesOn(mapLayersStore.get(), sources.map(source => source.id));
    const items = await Promise.all(on.map(async ({ id, show }) => {
        const layer = sources.find(source => source.id === id);
        if (!layer) { return []; }
        try {
            const marks = await layer.source.marks(show);
            return marks.map(mark => toPlacedShop(mark, layer.source.noun));
        } catch (error: unknown) {
            if (load === loads) { toastLoadFailure(`the ${layer.label} layer`)(error); }
            return [];
        }
    }));
    if (load !== loads) { return false; }
    layerItems = items.flat();
    return true;
}

/**
 * The results map's view of the results shown now, with the layers chosen
 * @param app - The app's handlers
 * @param focus - The shop the map opens on, if any (a clicked row's)
 * @returns The search, shops, Deal % lookup, the Nearby circle, the focused shop and the layers' items
 */
export function getResultsMapView(app: App, focus?: ShopPosition): ResultsMapView {
    const getDeviation = app.dataLoader.getDeviation();
    const { shops, total, focused } = aggregateResultShops(app.renderer.getResults(), getDeviation, RESULTS_MAP.MAX_SHOPS, focus);
    const scope = searchScopeStore.get();
    const search = describeRecentSearch({ buy: searchTerm(SEARCH_WANT_ID), pay: searchTerm(SEARCH_GIVE_ID), scope }).label;
    const { nearby } = scope;
    const layers = mapLayersStore.get();
    return {
        search, total, getDeviation, focused,
        shops: layers.shops ? shops : [],
        placed: layerItems,
        ...(!layers.shops && { shopsOff: true as const }),
        ...(!layers.players && { playersOff: true as const }),
        nearby: nearby && { origin: getDistanceOrigin(), radius: nearby.radius },
    };
}
