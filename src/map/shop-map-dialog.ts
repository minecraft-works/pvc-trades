/**
 * Shop Map Dialog Module
 *
 * Opens a Leaflet map centred on a shop, with the other shops as dots, the
 * players online and the coordinates of the selection; or the results map
 * (ADR-043): the shops of the current results, coloured by their best deal,
 * with the Nearby circle, one world at a time. Each time the dialog opens
 * (or the results map switches world) it starts a map session (map, tiles,
 * markers, live players); closing the dialog ends it: listeners, the player
 * feed and the frame loop stop and the map is removed, so nothing keeps
 * running or piles up across openings.
 *
 * @module map/shop-map-dialog
 */

import type * as L from 'leaflet';

import { DIALOG_IDS, SELECTORS } from '../constants.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import type { ShopLocation, ShopSummary } from '../search/shop-filter.js';
import { getTileCoords } from '../tile-coords.js';
import type { ShopFilter } from '../types.js';
import { shouldDisableAnimations } from '../types.js';
import { leaflet, loadLeaflet, removeMap } from './leaflet.js';
import { calculateFitZoom, getWorldDisplayName, getWorldId, toLeafletCoordsRelative } from './map-math.js';
import { setupOutsideGestures } from './outside-gestures.js';
import type { PlayerFeed } from './player-feed.js';
import { loadPlayerFeed } from './player-feed-loader.js';
import { countShopsPerWorld, groupTone, pickStartWorld, type ResultShop } from './result-shops.js';
import { describeResults, describeResultsTitle, fitResults, getResultsCenter, type ResultsMapView } from './results-map.js';
import { renderPlayerInfo, renderResultShopInfo, renderShopInfo } from './shop-map-info.js';
import { createShopMapMarkers, type ShopMapMarkers, Z_BELOW_SHOP_DOTS } from './shop-map-markers.js';
import { createShopMapPlayers, type ShopMapPlayers } from './shop-map-players.js';
import { createShopMapTiles } from './shop-map-tiles.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';

/** Player markers stack above shop dots and below the selected shop */
const Z_PLAYER = 5000;
/** Results map: the shop dots' click area, larger than the shop map's 16 px */
const RESULT_DOT_SIZE = 22;
/** Marks the dialog as the results map: its CSS puts the shops first */
const RESULTS_CLASS = 'map-dialog--results';
/** Tiles that fit across the map when it opens */
const INITIAL_VISIBLE_TILES = 3;

/** Dependencies for shop map dialog */
export interface ShopMapDialogDependencies {
    /** Called when map dialog closes and was opened from cart */
    onCloseFromCart: () => void;
    /** Check if dialog was opened from cart */
    isOpenedFromCart: () => boolean;
    /** Reset the opened-from-cart flag */
    clearOpenedFromCart: () => void;
    /** Get app config (specifically squaremap.playerRefreshMs) */
    getConfig: () => { squaremap: { playerRefreshMs: number } };
    /** Shop name, owner and trade count at a location */
    getShopSummary: (x: number, y: number, z: number, world: string) => ShopSummary | undefined;
    /** Shops of a player, if they have any */
    getOwnerSummary: (player: string) => ShopSummary | undefined;
    /** All shops with something in stock, shown as dots on the map */
    getShopLocations: () => readonly ShopLocation[];
    /** Show the results for one shop (the map dialog closes first) */
    showShopTrades: (filter: ShopFilter) => void;
    /** The shops of the current results, for the results map */
    getResultsView: () => ResultsMapView;
}

/** Handler returned by factory */
export interface ShopMapDialogHandler {
    /** Open the map dialog at specified coordinates */
    open: (x: number, y: number, z: number, world: string) => void;
    /** Open the map of the current results */
    openResults: () => void;
    /** Get the current Leaflet map instance (for testing) */
    getMap: () => L.Map | undefined;
}

/** Elements of the map dialog */
interface MapElements {
    readonly dialog: HTMLDialogElement;
    readonly container: HTMLElement;
    readonly coords: HTMLElement;
    readonly shopInfo: HTMLElement | null;
    /** Switches the results map to another world */
    readonly worldToggle: HTMLButtonElement | null;
    /** The results map's title */
    readonly title: HTMLElement | null;
}

/** What a map session shows */
interface SessionContent<S extends ShopLocation> {
    readonly worldId: string;
    /** Tile the map's coordinates are relative to */
    readonly center: CenterTile;
    /** Shops shown as dots */
    readonly shops: readonly S[];
    /** A modifier for a shop's dot (`shop-dot-marker--good`) */
    readonly dotModifier?: (shop: S) => string;
    /** Overlapping dots are drawn as one, with this modifier (`shop-dot-marker--good`) */
    readonly groupModifier?: (shops: readonly S[]) => string;
    /** The results map: bigger shop dots, players beneath them */
    readonly results?: boolean;
    /** Show a clicked shop's details */
    readonly showShop: (shop: S) => void;
    /** Where the pin starts, and whether it shows before a shop is picked */
    readonly pin: L.LatLngLiteral;
    readonly pinVisible: boolean;
    /** Set the first view, once the map has its size */
    readonly setView: (map: L.Map) => void;
}

/** One opening of the map, from `open()` until the dialog closes */
interface MapSession {
    readonly map: L.Map;
    readonly markers: ShopMapMarkers;
    readonly players: ShopMapPlayers;
}

/**
 * Leaflet map options, without animations when they are turned off
 * @returns Map options for CRS.Simple with free zoom
 */
function createMapConfig(): L.MapOptions {
    const animationOptions = shouldDisableAnimations() ? {
        fadeAnimation: false,
        zoomAnimation: false,
        markerZoomAnimation: false
    } : {};

    return {
        crs: leaflet().CRS.Simple,
        minZoom: -5,
        maxZoom: 6,
        zoomControl: false,
        attributionControl: false,
        zoomSnap: 0,
        zoomDelta: 0.5,
        ...animationOptions
    };
}

/**
 * Find the map dialog's elements
 * @returns The elements, or undefined when the page lacks them
 */
function findMapElements(): MapElements | undefined {
    const dialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    const container = document.querySelector('#map-container');
    const coords = document.querySelector('#map-coords');
    if (!dialog || !(container instanceof HTMLElement) || !(coords instanceof HTMLElement)) { return undefined; }
    return {
        dialog, container, coords,
        shopInfo: document.querySelector<HTMLElement>('#map-shop-info'),
        worldToggle: document.querySelector<HTMLButtonElement>('#map-world-toggle'),
        title: document.querySelector<HTMLElement>('#map-title'),
    };
}

/**
 * Make the close button close the dialog (once per page)
 * @param dialog - Map dialog
 */
function setupCloseButton(dialog: HTMLDialogElement): void {
    const closeButton = dialog.querySelector<HTMLElement>('#close-map');
    if (closeButton && !Object.hasOwn(closeButton.dataset, 'initialized')) {
        closeButton.dataset['initialized'] = 'true';
        closeButton.addEventListener('click', () => dialog.close());
    }
}

/**
 * Create shop map dialog handler
 * @param deps - External dependencies injected from main.ts
 * @returns Handler with open/close functions for the shop map dialog
 */
export function createShopMapDialogHandler(deps: ShopMapDialogDependencies): ShopMapDialogHandler {
    const { getShopSummary, getOwnerSummary, showShopTrades } = deps;
    /** The open map, set once Leaflet has loaded */
    let session: MapSession | undefined;
    /** Aborted when the open map closes: ends the session and its listeners */
    let sessionController: AbortController | undefined;
    /** What the results map's world toggle does now, if it shows */
    let showNextWorld: (() => void) | undefined;

    /**
     * Make the world toggle switch the results map's world (once per page)
     * @param toggle - The toggle button
     */
    function setupWorldToggle(toggle: HTMLButtonElement): void {
        if (Object.hasOwn(toggle.dataset, 'initialized')) { return; }
        toggle.dataset['initialized'] = 'true';
        toggle.addEventListener('click', () => { showNextWorld?.(); });
    }

    function showShopDetails(elements: MapElements, x: number, y: number, z: number, world: string): void {
        elements.coords.textContent = `${getWorldDisplayName(world)}: ${x}, ${y}, ${z}`;
        if (elements.shopInfo) { renderShopInfo(elements.shopInfo, getShopSummary(x, y, z, world), showShopTrades); }
    }

    /**
     * Make a shop dot the selected shop: move the pin there and show its details.
     * Any selected player is deselected.
     * @param center - Tile the map's coordinates are relative to
     * @param shop - Clicked shop
     * @param showDetails - Show the shop's details
     */
    function selectShop(center: CenterTile, shop: ShopLocation, showDetails: () => void): void {
        session?.players.select(undefined);
        session?.markers.pin.setOpacity(1);
        showDetails();
        if (!session) { return; }
        const { lat, lng } = toLeafletCoordsRelative(shop.x, shop.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
        session.markers.pin.setLatLng([lat, lng]);
        session.map.panTo([lat, lng]);
    }

    /**
     * Make a player the selection instead of the shop: hide the shop circle,
     * show the player (and a button for their shops' trades) and fly there
     * @param elements - Map dialog elements
     * @param name - Clicked player
     */
    function selectPlayer(elements: MapElements, name: string): void {
        session?.markers.pin.setOpacity(0);
        if (elements.shopInfo) { renderPlayerInfo(elements.shopInfo, name, getOwnerSummary(name), showShopTrades); }
        session?.players.select(name);
    }

    function startSession<S extends ShopLocation>(elements: MapElements, content: SessionContent<S>, signal: AbortSignal, feed: PlayerFeed): MapSession {
        const { worldId, center } = content;
        const map = leaflet().map(elements.container, createMapConfig());
        const tiles = createShopMapTiles(map, { worldId, center });
        const markers = createShopMapMarkers(map, {
            worldId,
            center,
            container: elements.container,
            pin: content.pin,
            shops: content.shops,
            ...(content.dotModifier && { dotModifier: content.dotModifier }),
            ...(content.groupModifier && { groupModifier: content.groupModifier }),
            ...(content.results && { dotSize: RESULT_DOT_SIZE }),
            onSelectShop: shop => { selectShop(center, shop, () => { content.showShop(shop); }); },
        });
        if (!content.pinVisible) { markers.pin.setOpacity(0); }
        const players = createShopMapPlayers({
            map,
            worldId,
            center,
            tiles,
            signal,
            feed,
            dialog: elements.dialog,
            coordsElement: elements.coords,
            // On the results map the shops are the point: players go beneath them
            zIndexOffset: content.results ? Z_BELOW_SHOP_DOTS : Z_PLAYER,
            onPlayerClick: name => { selectPlayer(elements, name); },
        });

        map.invalidateSize();
        content.setView(map);
        markers.refresh();
        tiles.loadVisible();
        // Exposed for E2E tests
        globalThis.__leafletMap = map;

        signal.addEventListener('abort', () => {
            players.dispose();
            tiles.dispose();
            removeMap(map);
            if (globalThis.__leafletMap === map) { globalThis.__leafletMap = undefined; }
            if (session?.map === map) { session = undefined; }
        }, { once: true });
        return { map, markers, players };
    }

    /**
     * Open the dialog (if it is not open yet) with a new map session
     * @param elements - Map dialog elements
     * @param content - What the map shows
     */
    function openSession<S extends ShopLocation>(elements: MapElements, content: SessionContent<S>): void {
        const { dialog } = elements;
        dialog.classList.toggle(RESULTS_CLASS, content.results === true);

        // A map that is still open (or still loading) ends before the new one starts
        sessionController?.abort();
        const controller = new AbortController();
        sessionController = controller;
        const { signal } = controller;

        setupCloseButton(dialog);
        setupOutsideGestures(dialog, () => session?.map, signal);
        dialog.addEventListener('close', () => {
            controller.abort();
            if (deps.isOpenedFromCart()) {
                deps.clearOpenedFromCart();
                deps.onCloseFromCart();
            }
        }, { once: true, signal });
        if (!dialog.open) { openDialog(DIALOG_IDS.MAP); }

        void Promise.all([loadPlayerFeed(deps.getConfig().squaremap.playerRefreshMs), loadLeaflet()]).then(([feed]) => requestAnimationFrame(() => {
            // Closed (or opened elsewhere) before Leaflet was ready
            if (signal.aborted) { return; }
            session = startSession(elements, content, signal, feed);
        }));
    }

    function open(x: number, y: number, z: number, world: string): void {
        const elements = findMapElements();
        if (!elements) { return; }
        showNextWorld = undefined;
        elements.worldToggle?.classList.add('hidden');
        showShopDetails(elements, x, y, z, world);
        const center = getTileCoords(x, z, TILE_CONFIG.tileSize);
        const pin = toLeafletCoordsRelative(x, z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
        openSession(elements, {
            pin,
            worldId: getWorldId(world),
            center: { tileX: center.tileX, tileZ: center.tileZ },
            shops: deps.getShopLocations(),
            pinVisible: true,
            showShop: shop => { showShopDetails(elements, shop.x, shop.y, shop.z, shop.world); },
            setView: (map) => {
                const size = map.getSize();
                map.setView(pin, calculateFitZoom(Math.min(size.x, size.y), TILE_CONFIG.tileSize * INITIAL_VISIBLE_TILES));
            },
        });
    }

    /**
     * Show one world of the results map; the world toggle offers the next one
     * @param elements - Map dialog elements
     * @param view - The shops of the results
     * @param worldId - World to show
     */
    function showResultsWorld(elements: MapElements, view: ResultsMapView, worldId: string): void {
        const worlds = countShopsPerWorld(view.shops);
        const next = worlds[(worlds.findIndex(entry => entry.world === worldId) + 1) % worlds.length];
        const toggle = elements.worldToggle;
        showNextWorld = next && next.world !== worldId ? () => { showResultsWorld(elements, view, next.world); } : undefined;
        if (toggle) {
            setupWorldToggle(toggle);
            toggle.classList.toggle('hidden', !showNextWorld);
            toggle.dataset['world'] = worldId;
            toggle.textContent = next ? `${getWorldDisplayName(next.world)} (${String(next.count)}) ›` : '';
            toggle.title = next ? `Show the results in the ${getWorldDisplayName(next.world)}` : '';
        }
        elements.coords.textContent = describeResults(view, worldId);
        if (elements.title) { elements.title.textContent = describeResultsTitle(view); }
        elements.shopInfo?.classList.add('hidden');
        const center = getResultsCenter(view, worldId);
        openSession<ResultShop>(elements, {
            worldId,
            center,
            shops: view.shops,
            pin: { lat: 0, lng: 0 },
            pinVisible: false,
            results: true,
            dotModifier: shop => shop.tone,
            groupModifier: shops => groupTone(shops),
            showShop: (shop) => {
                elements.coords.textContent = `${getWorldDisplayName(shop.world)}: ${shop.x}, ${shop.y}, ${shop.z}`;
                if (elements.shopInfo) {
                    renderResultShopInfo(elements.shopInfo, shop, getShopSummary(shop.x, shop.y, shop.z, shop.world), { onShowTrades: showShopTrades, getDeviation: view.getDeviation });
                }
            },
            setView: (map) => { fitResults(map, view, worldId, center); },
        });
    }

    function openResults(): void {
        const elements = findMapElements();
        if (!elements) { return; }
        const view = deps.getResultsView();
        showResultsWorld(elements, view, pickStartWorld(countShopsPerWorld(view.shops), view.nearby?.origin.world));
    }

    return {
        open,
        openResults,
        getMap: () => session?.map
    };
}
