/**
 * What the results map shows (ADR-043): the shops of the results on the
 * page, the Nearby circle while that filter is on, and the Map view's
 * layers (ADR-058 §2a): players, player shops and admin shops, each on or off, and
 * the gallery views' items (Collectables, Art) in the search's shops, placed
 * in the world, or both. In the maps chunk (app/maps-lazy.ts), so the
 * grouping loads with the map.
 *
 * @module app/results-map-view
 */

import { formatName } from '../formatting.js';
import { galleriesOn, shopLayersOff, shopsOfLayers } from '../map/map-layers.js';
import { aggregateResultShops, type ResultShop, type ShopPosition, toPlacedShop } from '../map/result-shops.js';
import type { ResultsMapView } from '../map/results-map.js';
import type { ShopMapDialogDependencies } from '../map/shop-map-dialog.js';
import { toastLoadFailure } from '../rendering/toast.js';
import { describeRecentSearch } from '../search/recent-searches.js';
import { bookmarksStore } from '../stores/bookmarks-store.js';
import { searchScopeStore } from '../stores/index.js';
import { mapLayersStore } from '../stores/map-layers-store.js';
import type { Trade } from '../types.js';
import { type ViewId, VIEWS } from '../views/views.js';
import type { App, MapLayerSource } from './app.js';
import { getElement, SEARCH_GIVE_ID, SEARCH_WANT_ID } from './dom.js';
import { loadOnceKeeping } from './load-once.js';
import { getDistanceOrigin } from './nearby-setup.js';

/** Item icon renderer, loaded on demand via the existing collectables chunk when a trade row is clicked */
const collectablesPage = loadOnceKeeping(async () => import('../collectables/collectables-page.js'));

/**
 * Draw a clicked trade's result item into the selected marker slot on the map
 * @param slot - Picture slot of the selected marker
 * @param trade - Clicked trade
 * @param label - Formatted item name (for the fallback letter)
 */
function drawTradeItem(slot: HTMLElement, trade: Trade, label: string): void {
    void collectablesPage.load().then(({ drawTradeItemOnMap }) => {
        drawTradeItemOnMap(slot, trade.resultItem, label);
    }).catch(() => { /* fallback text already shown or empty */ });
}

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
 * A gallery view's name, as its tab says it (without its count)
 * @param id - The view
 * @returns The name
 */
function tabName(id: string): string {
    return document.querySelector(`#view-tab-${id}`)?.firstChild?.textContent?.trim() ?? id;
}

/**
 * The gallery views with a layer on the Map view, in the tabs' order: those enabled now
 * @param app - The app's handlers
 * @returns Each with its layer
 */
function mapLayers(app: App): readonly { readonly id: ViewId; readonly source: MapLayerSource }[] {
    return VIEWS.flatMap((id) => {
        const source = app.views.layer(id);
        const tab = document.querySelector<HTMLButtonElement>(`#view-tab-${id}`);
        return source && tab?.disabled === false ? [{ id, source }] : [];
    });
}

/**
 * Load the items of the gallery layers that are on, for the search now: the
 * map draws once they are in. A layer whose code or data can't be had is
 * told and shows nothing; the next drawing tries it again
 * @param app - The app's handlers
 * @returns Whether this is still the latest load (an earlier one draws nothing)
 */
async function loadLayerItems(app: App): Promise<boolean> {
    const load = ++loads;
    const sources = mapLayers(app);
    const on = galleriesOn(mapLayersStore.get(), sources.map(source => source.id));
    const items = await Promise.all(on.map(async ({ id, show }) => {
        const layer = sources.find(source => source.id === id);
        if (!layer) { return []; }
        try {
            const marks = await layer.source.marks(show);
            return marks.map(mark => toPlacedShop(mark, layer.source.noun));
        } catch (error: unknown) {
            if (load === loads) { toastLoadFailure(`the ${tabName(id)} layer`)(error); }
            return [];
        }
    }));
    if (load !== loads) { return false; }
    layerItems = items.flat();
    return true;
}

/**
 * What the shop map dialog needs for the Map view: its view of the results,
 * its layers and the clicked trade's pin icon (here, in the maps chunk, to
 * keep them out of the initial bundle)
 * @param app - The app's handlers
 * @returns The dependencies
 */
export function resultsMapDependencies(app: App): Pick<ShopMapDialogDependencies, 'getResultsView' | 'getTradePin' | 'loadLayers' | 'galleryLayers' | 'inView'> {
    return {
        getResultsView: focus => getResultsMapView(app, focus),
        getTradePin: tradeKey => tradePinFor(app, tradeKey),
        loadLayers: async () => loadLayerItems(app),
        galleryLayers: () => mapLayers(app).map(({ id }) => ({ id, label: tabName(id) })),
        inView: () => app.views.current() === 'map',
    };
}

/**
 * Resolve a clicked trade's label and icon drawer for its map marker
 * @param app - The app's handlers
 * @param tradeKey - Clicked trade row's key
 * @returns Label and drawer, or undefined if the trade is not found
 */
function tradePinFor(app: App, tradeKey: string): { readonly label: string; readonly draw: (slot: HTMLElement) => void } | undefined {
    const trade = app.dataLoader.getTradeByKey(tradeKey);
    if (!trade) { return undefined; }
    const label = formatName(trade.resultItem);
    return { label, draw: (slot) => { drawTradeItem(slot, trade, label); } };
}

/**
 * Attach the clicked trade's item drawer and label to the focused shop when opened from a trade row
 * @param app - The app's handlers
 * @param focused - Focused shop, if found in the results
 * @param tradeKey - Clicked trade row's key, if any
 * @returns Enriched focused shop, or the original focused shop
 */
function withSelectedTrade(app: App, focused: ResultShop | undefined, tradeKey: string | undefined): ResultShop | undefined {
    if (!focused || tradeKey === undefined) { return focused; }
    const pin = tradePinFor(app, tradeKey);
    if (!pin) { return focused; }
    return { ...focused, tradeKey, selectedLabel: pin.label, selectedDraw: pin.draw };
}

/**
 * The results map's view of the results shown now, with the layers chosen
 * @param app - The app's handlers
 * @param focus - The shop the map opens on, if any (a clicked row's)
 * @returns The search, shops, Deal % lookup, the Nearby circle, the focused shop and the layers' items
 */
function getResultsMapView(app: App, focus?: ShopPosition): ResultsMapView {
    const getDeviation = app.dataLoader.getDeviation();
    const { shops, focused } = aggregateResultShops(app.renderer.getResults(), getDeviation, focus);
    const selectedFocus = withSelectedTrade(app, focused, focus?.tradeKey);
    const shopsWithFocus = selectedFocus && selectedFocus !== focused
        ? shops.map(shop => (shop === focused ? selectedFocus : shop))
        : shops;
    const scope = searchScopeStore.get();
    const search = describeRecentSearch({ buy: searchTerm(SEARCH_WANT_ID), pay: searchTerm(SEARCH_GIVE_ID), scope }).label;
    const { nearby } = scope;
    const layers = mapLayersStore.get();
    return {
        search, getDeviation,
        focused: selectedFocus,
        shops: shopsOfLayers(shopsWithFocus, layers),
        placed: layerItems,
        ...(shopLayersOff(layers) && { shopsOff: true as const }),
        ...(!layers.players && { playersOff: true as const }),
        ...(layers.viewMode === 'double' && { doubleView: true as const }),
        ...(layers.bookmarks && { bookmarks: bookmarksStore.getEnabled() }),
        nearby: nearby && { origin: getDistanceOrigin(), radius: nearby.radius },
    };
}
