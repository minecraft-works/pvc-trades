/**
 * One map session of the shop map dialog: the Leaflet map with its tiles,
 * shop dots and live players, from when the map is ready until the session's
 * signal aborts (the dialog closed or another session started), which
 * removes it all (ADR-043).
 *
 * @module map/shop-map-session-view
 */

import type * as L from 'leaflet';

import type { BookmarkDraft, BookmarkItem } from '../bookmarks/bookmark-item.js';
import { SELECTORS } from '../constants/selectors.js';
import { shouldDisableAnimations } from '../rendering/animations.js';
import { leaflet, removeMap } from './leaflet.js';
import { moveAsApp } from './map-camera.js';
import { getMinZoom } from './map-math.js';
import type { PlayerFeed } from './player-feed.js';
import type { ResultShop } from './result-shops.js';
import { addBookmarkMarkers, type BookmarkMapLayer } from './shop-map-bookmarks-view.js';
import { bindMapControls, type SelectedMapTarget } from './shop-map-controls-view.js';
import type { ShopSelection } from './shop-map-groups.js';
import type { MapContextInfoDeps } from './shop-map-info.js';
import { createShopMapMarkers, type ShopMapMarkers, Z_BELOW_SHOP_DOTS, Z_OVER_SHOP_DOTS } from './shop-map-markers.js';
import { createShopMapPlayers, type ShopMapPlayers } from './shop-map-players.js';
import { createShopMapTiles, type ShopMapTiles } from './shop-map-tiles.js';
import type { CenterTile } from './tile-pyramid.js';

/** Elements of the map dialog */
export interface MapElements {
    readonly dialog: HTMLDialogElement;
    readonly container: HTMLElement;
    readonly primaryPane: HTMLElement | null;
    readonly secondaryPane: HTMLElement | null;
    readonly secondaryContainer: HTMLElement | null;
    readonly coords: HTMLElement;
    /** Switches the results map to another world */
    readonly worldToggle: HTMLButtonElement | null;
    /** The results map's title */
    readonly title: HTMLElement | null;
    /** The Map view's Layers menu */
    readonly layers: HTMLElement | null;
    /** Fullscreen toggle button */
    readonly fullscreenButton: HTMLButtonElement | null;
}

/** What a map session shows */
export interface SessionContent {
    readonly worldId: string;
    /** Tile the map's coordinates are relative to */
    readonly center: CenterTile;
    /** Shops shown as dots: player shops white, admin shops black */
    readonly shops: readonly ResultShop[];
    /** Show a clicked shop's details */
    readonly showShop: (shop: ResultShop) => void;
    /** The shop selected at first, if any */
    readonly selected: ResultShop | undefined;
    /** Set the first view, once the map has its size */
    readonly setView: (map: L.Map) => void;
    /** Draw what goes over the map besides the markers (the Nearby circle), once it has a view; removed when the content changes */
    readonly overlay: (map: L.Map) => L.Layer | undefined;
    /** Players stack over the shop dots (one shop alone); on the results map the shops stay on top */
    readonly playersOverShops: boolean;
    /** Whether the players show (the Map view's Players layer) */
    readonly players: boolean;
    /** Configured maximum zoom-out span in blocks for this world */
    readonly maxSpanBlocks?: number | undefined;
    /** Enabled personal bookmarks shown on this map */
    readonly bookmarks?: readonly BookmarkItem[] | undefined;
    /** Focused bookmark id to highlight with a clear selection ring */
    readonly selectedBookmarkId?: string | undefined;
}

/** One opening of the map, from `open()` until the dialog closes */
export interface MapSession {
    readonly map: L.Map;
    /** The markers shown now: others take their place when the content changes */
    readonly markers: ShopMapMarkers<ResultShop>;
    /** The players shown now: none while their layer is off */
    readonly players: ShopMapPlayers;
    /** The bookmarks shown now, if any */
    readonly bookmarks: BookmarkMapLayer | undefined;
    /** Show other content of the session's world (its centre tile too) on the same map: its tiles and view stay */
    readonly show: (content: SessionContent) => void;
}

/** How a session runs and what it tells the dialog */
export interface MapSessionOptions {
    /** Ends the session when aborted */
    readonly signal: AbortSignal;
    readonly feed: PlayerFeed;
    /** A shop dot was clicked (with a "+N" too: the map then flies in, unpanned) */
    readonly onSelectShop: (shop: ResultShop, selection: ShopSelection) => void;
    /** The map's ground was clicked: no marker, and not a drag */
    readonly onGroundClick: () => void;
    /** A player was clicked */
    readonly onPlayerClick: (name: string) => void;
    /** A bookmark marker was clicked */
    readonly onBookmarkClick?: ((bookmark: BookmarkItem) => void) | undefined;
    /** Open the Bookmarks dialog prefilled from a map right-click */
    readonly onAddBookmark?: ((draft: BookmarkDraft) => void) | undefined;
    /** Look up the currently selected target on this session for forgiving long-press / right-click */
    readonly getSelectedTarget?: ((session: MapSession) => SelectedMapTarget | undefined) | undefined;
    /** Callbacks and lookups for entity info & actions inside the context menu */
    readonly contextInfo?: MapContextInfoDeps | undefined;
    /** Restore the resting coordinates label after mouseout */
    readonly restoreCoords: () => void;
    /** Called after fullscreen toggles so a secondary pane can invalidate its size */
    readonly onFullscreenChange?: (() => void) | undefined;
    /** Override container/pane for a secondary map (Double view) */
    readonly target?: { readonly container: HTMLElement; readonly pane: HTMLElement } | undefined;
    /** The session ended and its map is gone */
    readonly onEnd: (map: L.Map) => void;
}

/**
 * Nothing to do: the players of a map without them
 */
function noPlayerAction(): void {
    // No players on this map
}

/**
 * No player to look up on a map without players
 * @returns Nothing
 */
function noPlayer(): undefined {
    return;
}

/** The players of a map without them: nothing to select or stop */
const NO_PLAYERS: ShopMapPlayers = { select: noPlayerAction, getPlayer: noPlayer, pointOf: noPlayer, dispose: noPlayerAction };

/**
 * Find the map dialog's elements
 * @returns The elements, or undefined when the page lacks them
 */
export function findMapElements(): MapElements | undefined {
    const dialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    const container = document.querySelector('#map-container');
    const coords = document.querySelector('#map-coords');
    if (!dialog || !(container instanceof HTMLElement) || !(coords instanceof HTMLElement)) { return undefined; }
    return {
        dialog, container, coords,
        primaryPane: document.querySelector<HTMLElement>('#map-pane-primary'),
        secondaryPane: document.querySelector<HTMLElement>('#map-pane-secondary'),
        secondaryContainer: document.querySelector<HTMLElement>('#map-container-secondary'),
        worldToggle: document.querySelector<HTMLButtonElement>('#map-world-toggle'),
        title: document.querySelector<HTMLElement>('#map-title'),
        layers: document.querySelector<HTMLElement>('#map-layers'),
        fullscreenButton: document.querySelector<HTMLButtonElement>('#map-fullscreen'),
    };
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
        maxZoom: 6,
        zoomControl: false,
        attributionControl: false,
        zoomSnap: 0,
        zoomDelta: 0.5,
        ...animationOptions
    };
}

/**
 * Let the map zoom out as far as its size and world span allow ({@link getMinZoom}), now and whenever it is resized
 * @param map - The map
 * @param maxSpanBlocks - Optional configured world span in blocks
 */
export function followMinZoom(map: L.Map, maxSpanBlocks?: number): void {
    const limit = (): void => {
        const size = map.getSize();
        // Zooming in to the new limit is the app's move, not the user's
        moveAsApp(map, () => map.setMinZoom(getMinZoom(size.x, size.y, maxSpanBlocks)));
    };
    limit();
    map.on('resize', limit);
}

/**
 * Create the bookmark markers layer when the session content includes bookmarks
 * @param map - Leaflet map
 * @param shown - Session content
 * @param onBookmarkClick - Click callback
 * @returns LayerGroup, or undefined when there are no bookmarks
 */
function createBookmarkLayer(map: L.Map, shown: SessionContent, onBookmarkClick?: (bookmark: BookmarkItem) => void): BookmarkMapLayer | undefined {
    if (!shown.bookmarks || shown.bookmarks.length === 0) { return undefined; }
    return addBookmarkMarkers(map, { worldId: shown.worldId, center: shown.center, bookmarks: shown.bookmarks, selectedBookmarkId: shown.selectedBookmarkId, onBookmarkClick: (bookmark) => { onBookmarkClick?.(bookmark); } });
}

function createSessionMarkers(map: L.Map, container: HTMLElement, shown: SessionContent, onSelectShop: MapSessionOptions['onSelectShop'], drawn?: ReadonlyMap<string, HTMLElement>): ShopMapMarkers<ResultShop> {
    return createShopMapMarkers(map, {
        worldId: shown.worldId, center: shown.center, selected: shown.selected, shops: shown.shops,
        dotModifier: shop => shop.kind, placedDraw: shop => shop.draw, placedKey: shop => shop.key,
        selectedDraw: shop => shop.selectedDraw, selectedLabel: shop => shop.selectedLabel,
        // Where dots would overlap the best deal shows: the lowest Deal %, a shop not judged last
        dotPriority: shop => shop.best?.percent ?? Number.POSITIVE_INFINITY,
        drawn, container, onSelectShop,
    });
}

/**
 * Start a map session: the map, its tiles, shop dots and players. Leaflet
 * must be loaded. The map and its tiles last as long as the session; what
 * it shows (dots, placed things, the Nearby circle, players) can change
 * without them ({@link MapSession.show}), so the map never flickers or moves
 * for it
 * @param elements - Map dialog elements
 * @param content - What the map shows
 * @param options - Signal, player feed and callbacks
 * @returns The session, until its signal aborts
 */
export function startMapSession(elements: MapElements, content: SessionContent, options: MapSessionOptions): MapSession {
    const { worldId, center } = content;
    const { signal } = options;
    const isSecondary = options.target !== undefined;
    const container = options.target?.container ?? elements.container;
    const pane = options.target?.pane ?? elements.primaryPane ?? elements.dialog;
    const map = leaflet().map(container, createMapConfig());
    followMinZoom(map, content.maxSpanBlocks);
    const tiles = createShopMapTiles(map, { worldId, center });
    const startPlayers = (shown: SessionContent): ShopMapPlayers => (shown.players ? followPlayers({ map, tiles, elements, pane, signal, options }, shown) : NO_PLAYERS);
    let markers = createSessionMarkers(map, container, content, options.onSelectShop);
    let bookmarkLayer: BookmarkMapLayer | undefined;
    let overlay: L.Layer | undefined;

    map.invalidateSize();
    content.setView(map);
    // Start players after setView so synchronous feed replays create markers whose DOM elements already exist
    let players = startPlayers(content);
    bookmarkLayer = createBookmarkLayer(map, content, options.onBookmarkClick);
    overlay = content.overlay(map);
    markers.refresh();
    tiles.loadVisible();
    // Markers keep their clicks to themselves, and Leaflet sends none after a drag: this is the ground
    map.on('click', options.onGroundClick);

    const session: MapSession = {
        map,
        get markers() { return markers; },
        get players() { return players; },
        get bookmarks() { return bookmarkLayer; },
        show(shown) {
            // Placed things already drawn move onto the new markers: no picture is fetched or painted again
            const drawn = markers.drawn();
            markers.remove();
            markers = createSessionMarkers(map, container, shown, options.onSelectShop, drawn);
            // Players stay as they are (moving, selected) unless their layer was turned on or off
            if (shown.players !== (players !== NO_PLAYERS)) {
                players.dispose();
                players = startPlayers(shown);
            }
            bookmarkLayer?.remove();
            bookmarkLayer = createBookmarkLayer(map, shown, options.onBookmarkClick);
            overlay?.remove();
            overlay = shown.overlay(map);
            markers.refresh();
        },
    };

    bindMapControls({
        map,
        worldId,
        center,
        signal,
        pane,
        container,
        dialog: elements.dialog,
        coords: elements.coords,
        fullscreenButton: isSecondary ? undefined : elements.fullscreenButton,
        onFullscreenChange: options.onFullscreenChange,
        getPlayers: () => players,
        getMarkerShop: element => markers.shopOf(element),
        getBookmark: id => bookmarkLayer?.getBookmark(id),
        getSelectedTarget: () => options.getSelectedTarget?.(session),
        contextInfo: options.contextInfo,
        restoreCoords: options.restoreCoords,
        onAddBookmark: options.onAddBookmark,
    });
    // Exposed for E2E tests (primary map only)
    if (!isSecondary) { globalThis.__leafletMap = map; }

    signal.addEventListener('abort', () => {
        bookmarkLayer?.remove();
        players.dispose();
        tiles.dispose();
        removeMap(map);
        if (!isSecondary && globalThis.__leafletMap === map) { globalThis.__leafletMap = undefined; }
        options.onEnd(map);
    }, { once: true });
    return session;
}

/**
 * Show the players of a session's world and keep them moving, until the
 * session ends or they are disposed (their layer turned off)
 * @param session - The session's map, tiles, elements, signal and options
 * @param session.map - The map
 * @param session.tiles - Its tiles
 * @param session.elements - The map dialog's elements
 * @param session.pane - The pane element hosting the map and edge markers
 * @param session.signal - Ends the session
 * @param session.options - The player feed and what a click on a player does
 * @param content - What the map shows: the world, the centre tile, the players' stacking
 * @returns The players
 */
function followPlayers(
    session: { readonly map: L.Map; readonly tiles: ShopMapTiles; readonly elements: MapElements; readonly pane: HTMLElement; readonly signal: AbortSignal; readonly options: MapSessionOptions },
    content: SessionContent,
): ShopMapPlayers {
    const { map, tiles, elements, pane, signal, options } = session;
    // Their own listeners end with them, so turning the layer on again doesn't listen twice
    const own = new AbortController();
    const end = (): void => { own.abort(); };
    signal.addEventListener('abort', end, { once: true });
    const players = createShopMapPlayers({
        map,
        tiles,
        worldId: content.worldId,
        center: content.center,
        signal: own.signal,
        feed: options.feed,
        dialog: pane,
        coordsElement: elements.coords,
        // The results map is about its shops: players go beneath them. One shop alone (a route stop, a flip):
        // a player standing at it goes over its dot, so pressing the player selects the player
        zIndexOffset: content.playersOverShops ? Z_OVER_SHOP_DOTS : Z_BELOW_SHOP_DOTS,
        onPlayerClick: options.onPlayerClick,
    });
    return {
        select: players.select,
        getPlayer: players.getPlayer,
        pointOf: players.pointOf,
        dispose: () => {
            players.dispose();
            signal.removeEventListener('abort', end);
            end();
        },
    };
}
