/**
 * Shop Map Dialog Module
 *
 * Opens a Leaflet map centred on a shop, with the other shops as dots, the
 * players online and the coordinates of the selection. Each time the dialog
 * opens it starts a map session (map, tiles, markers, live players); closing
 * the dialog ends it: listeners, the player feed and the frame loop stop and the map
 * is removed, so nothing keeps running or piles up across openings.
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
import { calculateFitZoom, getWorldDisplayName, getWorldId, toLeafletCoords, toLeafletCoordsRelative } from './map-math.js';
import { setupOutsideGestures } from './outside-gestures.js';
import type { PlayerFeed } from './player-feed.js';
import { loadPlayerFeed } from './player-feed-loader.js';
import { renderPlayerInfo, renderShopInfo } from './shop-map-info.js';
import { createShopMapMarkers, type ShopMapMarkers } from './shop-map-markers.js';
import { createShopMapPlayers, type ShopMapPlayers } from './shop-map-players.js';
import { createShopMapTiles } from './shop-map-tiles.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';

/** Player markers stack above shop dots and below the selected shop */
const Z_PLAYER = 5000;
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
}

/** Handler returned by factory */
export interface ShopMapDialogHandler {
    /** Open the map dialog at specified coordinates */
    open: (x: number, y: number, z: number, world: string) => void;
    /** Get the current Leaflet map instance (for testing) */
    getMap: () => L.Map | undefined;
}

/** Elements of the map dialog */
interface MapElements {
    readonly dialog: HTMLDialogElement;
    readonly container: HTMLElement;
    readonly coords: HTMLElement;
    readonly shopInfo: HTMLElement | null;
}

/** What a map session needs to start */
interface SessionStart {
    readonly elements: MapElements;
    readonly worldId: string;
    /** Opened location, in blocks */
    readonly x: number;
    readonly z: number;
    readonly center: CenterTile;
    readonly signal: AbortSignal;
    /** Live player positions */
    readonly feed: PlayerFeed;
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
    return { dialog, container, coords, shopInfo: document.querySelector<HTMLElement>('#map-shop-info') };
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
    /** Tile the open map's coordinates are relative to */
    let mapCenter: CenterTile = { tileX: 0, tileZ: 0 };

    function showShopDetails(elements: MapElements, x: number, y: number, z: number, world: string): void {
        elements.coords.textContent = `${getWorldDisplayName(world)}: ${x}, ${y}, ${z}`;
        if (elements.shopInfo) { renderShopInfo(elements.shopInfo, getShopSummary(x, y, z, world), showShopTrades); }
    }

    /**
     * Make a shop dot the selected shop: move the pin there and show its details.
     * Any selected player is deselected.
     * @param elements - Map dialog elements
     * @param shop - Clicked shop
     */
    function selectShop(elements: MapElements, shop: ShopLocation): void {
        session?.players.select(undefined);
        session?.markers.pin.setOpacity(1);
        showShopDetails(elements, shop.x, shop.y, shop.z, shop.world);
        if (!session) { return; }
        const { lat, lng } = toLeafletCoordsRelative(shop.x, shop.z, mapCenter.tileX, mapCenter.tileZ, TILE_CONFIG.tileSize);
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

    function startSession(start: SessionStart): MapSession {
        const { elements, worldId, center, signal } = start;
        const map = leaflet().map(elements.container, createMapConfig());
        const tiles = createShopMapTiles(map, { worldId, center });
        const pinPosition = toLeafletCoords(start.x, start.z, TILE_CONFIG.tileSize);
        const markers = createShopMapMarkers(map, {
            worldId,
            center,
            container: elements.container,
            pin: pinPosition,
            shops: deps.getShopLocations(),
            onSelectShop: shop => { selectShop(elements, shop); },
        });
        const players = createShopMapPlayers({
            map,
            worldId,
            center,
            tiles,
            signal,
            feed: start.feed,
            dialog: elements.dialog,
            coordsElement: elements.coords,
            zIndexOffset: Z_PLAYER,
            onPlayerClick: name => { selectPlayer(elements, name); },
        });

        map.invalidateSize();
        const size = map.getSize();
        const initialZoom = calculateFitZoom(Math.min(size.x, size.y), TILE_CONFIG.tileSize * INITIAL_VISIBLE_TILES);
        map.setView(pinPosition, initialZoom);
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

    function open(x: number, y: number, z: number, world: string): void {
        const elements = findMapElements();
        if (!elements) { return; }
        const { dialog } = elements;

        // A map that is still open (or still loading) ends before the new one starts
        sessionController?.abort();
        const controller = new AbortController();
        sessionController = controller;
        const { signal } = controller;

        const worldId = getWorldId(world);
        showShopDetails(elements, x, y, z, world);
        setupCloseButton(dialog);
        setupOutsideGestures(dialog, () => session?.map, signal);
        dialog.addEventListener('close', () => {
            controller.abort();
            if (deps.isOpenedFromCart()) {
                deps.clearOpenedFromCart();
                deps.onCloseFromCart();
            }
        }, { once: true, signal });

        const center = getTileCoords(x, z, TILE_CONFIG.tileSize);
        mapCenter = { tileX: center.tileX, tileZ: center.tileZ };
        openDialog(DIALOG_IDS.MAP);

        void Promise.all([loadPlayerFeed(deps.getConfig().squaremap.playerRefreshMs), loadLeaflet()]).then(([feed]) => requestAnimationFrame(() => {
            // Closed (or opened elsewhere) before Leaflet was ready
            if (signal.aborted) { return; }
            session = startSession({ elements, worldId, x, z, signal, feed, center: mapCenter });
        }));
    }

    return {
        open,
        getMap: () => session?.map
    };
}
