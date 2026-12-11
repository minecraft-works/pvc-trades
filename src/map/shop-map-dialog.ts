/**
 * Shop Map Dialog Module
 *
 * The results map (ADR-043): the shops of the current results, coloured by
 * their best deal, with the Nearby circle, one world at a time, players
 * faint beneath the shops. It opens fitted to the results (the header
 * button) or on one shop, selected (a clicked row, a flip, a route stop).
 * Each time the dialog opens (or switches world) it starts a map session
 * (map, tiles, markers, live players); closing the dialog ends it:
 * listeners, the player feed and the frame loop stop and the map is
 * removed, so nothing keeps running or piles up across openings.
 *
 * @module map/shop-map-dialog
 */

import type * as L from 'leaflet';

import { DIALOG_IDS, SELECTORS } from '../constants.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import type { ShopSummary } from '../search/shop-filter.js';
import { getTileCoords } from '../tile-coords.js';
import type { ShopFilter } from '../types.js';
import { shouldDisableAnimations } from '../types.js';
import { leaflet, loadLeaflet, removeMap } from './leaflet.js';
import { setupOutsideGestures } from './outside-gestures.js';
import type { PlayerFeed } from './player-feed.js';
import { loadPlayerFeed } from './player-feed-loader.js';
import { countShopsPerWorld, groupTone, pickStartWorld, type ResultShop, type ShopPosition, toShopWithoutResults } from './result-shops.js';
import { describeResults, describeResultsTitle, describeShopTitle, fitResults, focusResultShop, getResultsCenter, type ResultsMapView, viewOfShop } from './results-map.js';
import { renderPlayerInfo, renderResultShopInfo } from './shop-map-info.js';
import { createShopMapMarkers, type ShopMapMarkers, Z_BELOW_SHOP_DOTS } from './shop-map-markers.js';
import { createShopMapPlayers, type ShopMapPlayers } from './shop-map-players.js';
import { createShopMapTiles } from './shop-map-tiles.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';
import { getWorldDisplayName, getWorldId } from './worlds.js';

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
    /** Show the results for one shop (the map dialog closes first) */
    showShopTrades: (filter: ShopFilter) => void;
    /** The shops of the current results, for the results map; with a focus, also the shop there */
    getResultsView: (focus?: ShopPosition) => ResultsMapView;
}

/** Handler returned by factory */
export interface ShopMapDialogHandler {
    /** Open the results map on the shop at these coordinates, selected, among the current results (a row) */
    open: (x: number, y: number, z: number, world: string) => void;
    /** Open the map on the shop at these coordinates alone, selected (a route stop, a flip); `title` names a place that isn't a shop (map art) */
    openShop: (x: number, y: number, z: number, world: string, title?: string) => void;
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
interface SessionContent {
    readonly worldId: string;
    /** Tile the map's coordinates are relative to */
    readonly center: CenterTile;
    /** Shops shown as dots, coloured by their best deal */
    readonly shops: readonly ResultShop[];
    /** Show a clicked shop's details */
    readonly showShop: (shop: ResultShop) => void;
    /** The shop selected at first, if any */
    readonly selected: ResultShop | undefined;
    /** Set the first view, once the map has its size */
    readonly setView: (map: L.Map) => void;
}

/** What the map shows across its worlds */
interface MapContent {
    /** The results, or only the focused shop */
    readonly view: ResultsMapView;
    /** The shop the map opened on: selected whenever its world shows */
    readonly focus: ResultShop | undefined;
    /** Shops with a dot: the results', plus the focused shop when it isn't among them */
    readonly shops: readonly ResultShop[];
    readonly title: string;
}

/** One opening of the map, from `open()` until the dialog closes */
interface MapSession {
    readonly map: L.Map;
    readonly markers: ShopMapMarkers<ResultShop>;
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

    /**
     * Show a shop of the results map: its coordinates, and its pill with its matching trades
     * @param elements - Map dialog elements
     * @param view - The shops of the results
     * @param shop - The shop
     */
    function showResultShop(elements: MapElements, view: ResultsMapView, shop: ResultShop): void {
        elements.coords.textContent = `${getWorldDisplayName(shop.world)}: ${shop.x}, ${shop.y}, ${shop.z}`;
        if (elements.shopInfo) {
            renderResultShopInfo(elements.shopInfo, shop, getShopSummary(shop.x, shop.y, shop.z, shop.world), { onShowTrades: showShopTrades, getDeviation: view.getDeviation });
        }
    }

    /**
     * Make a shop dot the selected shop: move the pin there and show its details.
     * Any selected player is deselected.
     * @param shop - Clicked shop
     * @param showDetails - Show the shop's details
     */
    function selectShop(shop: ResultShop, showDetails: () => void): void {
        session?.players.select(undefined);
        showDetails();
        if (!session) { return; }
        session.markers.select(shop);
        session.map.panTo(session.markers.pin.getLatLng());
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

    function startSession(elements: MapElements, content: SessionContent, signal: AbortSignal, feed: PlayerFeed): MapSession {
        const { worldId, center } = content;
        const map = leaflet().map(elements.container, createMapConfig());
        const tiles = createShopMapTiles(map, { worldId, center });
        const markers = createShopMapMarkers(map, {
            worldId,
            center,
            container: elements.container,
            selected: content.selected,
            shops: content.shops,
            dotModifier: shop => shop.tone,
            groupModifier: shops => groupTone(shops),
            onSelectShop: shop => { selectShop(shop, () => { content.showShop(shop); }); },
        });
        const players = createShopMapPlayers({
            map,
            worldId,
            center,
            tiles,
            signal,
            feed,
            dialog: elements.dialog,
            coordsElement: elements.coords,
            // The shops are the point: players go beneath them
            zIndexOffset: Z_BELOW_SHOP_DOTS,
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
    function openSession(elements: MapElements, content: SessionContent): void {
        const { dialog } = elements;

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

    /**
     * Show the world toggle, offering the world after this one
     * @param elements - Map dialog elements
     * @param content - What the map shows
     * @param worldId - World shown
     */
    function offerNextWorld(elements: MapElements, content: MapContent, worldId: string): void {
        const worlds = countShopsPerWorld(content.shops);
        const next = worlds[(worlds.findIndex(entry => entry.world === worldId) + 1) % worlds.length];
        const toggle = elements.worldToggle;
        showNextWorld = next && next.world !== worldId ? () => { showResultsWorld(elements, content, next.world); } : undefined;
        if (!toggle) { return; }
        setupWorldToggle(toggle);
        toggle.classList.toggle('hidden', !showNextWorld);
        toggle.dataset['world'] = worldId;
        toggle.textContent = next ? `${getWorldDisplayName(next.world)} (${String(next.count)}) ›` : '';
        toggle.title = next ? `Show the results in the ${getWorldDisplayName(next.world)}` : '';
    }

    /**
     * Show one world of the map: on the focused shop (selected) in its
     * world, else fitted to the world's shops; the world toggle offers the next world
     * @param elements - Map dialog elements
     * @param content - What the map shows
     * @param worldId - World to show
     */
    function showResultsWorld(elements: MapElements, content: MapContent, worldId: string): void {
        const { view, focus } = content;
        offerNextWorld(elements, content, worldId);
        if (elements.title) { elements.title.textContent = content.title; }
        const selected = focus && getWorldId(focus.world) === worldId ? focus : undefined;
        const center = selected ? getTileCoords(selected.x, selected.z, TILE_CONFIG.tileSize) : getResultsCenter(view, worldId);
        if (selected) {
            showResultShop(elements, view, selected);
        } else {
            elements.coords.textContent = describeResults(view, worldId);
            elements.shopInfo?.classList.add('hidden');
        }
        openSession(elements, {
            worldId,
            selected,
            shops: content.shops,
            center: { tileX: center.tileX, tileZ: center.tileZ },
            showShop: (shop) => { showResultShop(elements, view, shop); },
            setView: (map) => {
                if (selected) { focusResultShop(map, view, selected, center); } else { fitResults(map, view, worldId, center); }
            },
        });
    }

    /**
     * The shop at a location as the map shows it, without results
     * @param position - Its location
     * @returns The shop with its name and owner, if known
     */
    function shopAt(position: ShopPosition): ResultShop {
        const summary = getShopSummary(position.x, position.y, position.z, position.world);
        return toShopWithoutResults({ ...position, shopName: summary?.shopName, shopOwner: summary?.shopOwner });
    }

    function open(x: number, y: number, z: number, world: string): void {
        const elements = findMapElements();
        if (!elements) { return; }
        const view = deps.getResultsView({ x, y, z, world });
        const focus = view.focused ?? shopAt({ x, y, z, world });
        // A shop past the cap, or not among the results, still gets its dot and its world
        const shops = view.shops.includes(focus) ? view.shops : [...view.shops, focus];
        showResultsWorld(elements, { view, focus, shops, title: describeResultsTitle(view) }, getWorldId(world));
    }

    function openShop(x: number, y: number, z: number, world: string, title?: string): void {
        const elements = findMapElements();
        if (!elements) { return; }
        // A titled place (where map art hangs) is no shop: its dot carries the title
        const focus = title === undefined ? shopAt({ x, y, z, world }) : toShopWithoutResults({ x, y, z, world, shopName: title, shopOwner: undefined });
        // Only this shop: the current search has nothing to do with a route stop or a flip
        const view = viewOfShop(focus);
        showResultsWorld(elements, { view, focus, shops: view.shops, title: describeShopTitle(focus) }, getWorldId(world));
    }

    function openResults(): void {
        const elements = findMapElements();
        if (!elements) { return; }
        const view = deps.getResultsView();
        const content = { view, focus: undefined, shops: view.shops, title: describeResultsTitle(view) };
        showResultsWorld(elements, content, pickStartWorld(countShopsPerWorld(view.shops), view.nearby?.origin.world));
    }

    return {
        open,
        openShop,
        openResults,
        getMap: () => session?.map
    };
}
