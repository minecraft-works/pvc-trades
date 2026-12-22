/**
 * One map session of the shop map dialog: the Leaflet map with its tiles,
 * shop dots and live players, from when the map is ready until the session's
 * signal aborts (the dialog closed or another session started), which
 * removes it all (ADR-043).
 *
 * @module map/shop-map-session-view
 */

import type * as L from 'leaflet';

import { SELECTORS } from '../constants/selectors.js';
import { shouldDisableAnimations } from '../rendering/animations.js';
import { leaflet, removeMap } from './leaflet.js';
import { moveAsApp } from './map-camera.js';
import { getMinZoom } from './map-math.js';
import type { PlayerFeed } from './player-feed.js';
import type { ResultShop } from './result-shops.js';
import { createShopMapMarkers, type ShopMapMarkers, Z_BELOW_SHOP_DOTS, Z_OVER_SHOP_DOTS } from './shop-map-markers.js';
import { createShopMapPlayers, type ShopMapPlayers } from './shop-map-players.js';
import { createShopMapTiles } from './shop-map-tiles.js';
import type { CenterTile } from './tile-pyramid.js';

/** Elements of the map dialog */
export interface MapElements {
    readonly dialog: HTMLDialogElement;
    readonly container: HTMLElement;
    readonly coords: HTMLElement;
    readonly shopInfo: HTMLElement | null;
    /** Switches the results map to another world */
    readonly worldToggle: HTMLButtonElement | null;
    /** The results map's title */
    readonly title: HTMLElement | null;
    /** The Map view's Layers menu */
    readonly layers: HTMLElement | null;
}

/** What a map session shows */
export interface SessionContent {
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
    /** Players stack over the shop dots (one shop alone); on the results map the shops stay on top */
    readonly playersOverShops: boolean;
    /** Whether the players show (the Map view's Players layer) */
    readonly players: boolean;
}

/** One opening of the map, from `open()` until the dialog closes */
export interface MapSession {
    readonly map: L.Map;
    readonly markers: ShopMapMarkers<ResultShop>;
    readonly players: ShopMapPlayers;
}

/** How a session runs and what it tells the dialog */
export interface MapSessionOptions {
    /** Ends the session when aborted */
    readonly signal: AbortSignal;
    readonly feed: PlayerFeed;
    /** A shop dot was clicked */
    readonly onSelectShop: (shop: ResultShop) => void;
    /** A grouped dot was clicked, before the map flies in */
    readonly onOpenGroup?: (() => void) | undefined;
    /** A player was clicked */
    readonly onPlayerClick: (name: string) => void;
    /** The session ended and its map is gone */
    readonly onEnd: (map: L.Map) => void;
}

/**
 * Nothing to do: the players of a map without them
 */
function noPlayerAction(): void {
    // No players on this map
}

/** The players of a map without them: nothing to select or stop */
const NO_PLAYERS: ShopMapPlayers = { select: noPlayerAction, dispose: noPlayerAction };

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
        shopInfo: document.querySelector<HTMLElement>('#map-shop-info'),
        worldToggle: document.querySelector<HTMLButtonElement>('#map-world-toggle'),
        title: document.querySelector<HTMLElement>('#map-title'),
        layers: document.querySelector<HTMLElement>('#map-layers'),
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
 * Let the map zoom out as far as its size allows ({@link getMinZoom}), now and whenever it is resized
 * @param map - The map
 */
export function followMinZoom(map: L.Map): void {
    const limit = (): void => {
        const size = map.getSize();
        // Zooming in to the new limit is the app's move, not the user's
        moveAsApp(map, () => map.setMinZoom(getMinZoom(size.x, size.y)));
    };
    limit();
    map.on('resize', limit);
}

/**
 * Start a map session: the map, its tiles, shop dots and players. Leaflet
 * must be loaded.
 * @param elements - Map dialog elements
 * @param content - What the map shows
 * @param options - Signal, player feed and callbacks
 * @returns The session, until its signal aborts
 */
export function startMapSession(elements: MapElements, content: SessionContent, options: MapSessionOptions): MapSession {
    const { worldId, center } = content;
    const { signal } = options;
    const map = leaflet().map(elements.container, createMapConfig());
    followMinZoom(map);
    const tiles = createShopMapTiles(map, { worldId, center });
    const markers = createShopMapMarkers(map, {
        worldId,
        center,
        container: elements.container,
        selected: content.selected,
        shops: content.shops,
        dotModifier: shop => shop.tone,
        placedDraw: shop => shop.draw,
        // Where dots would overlap the best deal shows: the lowest Deal %, a shop not judged last
        dotPriority: shop => shop.best?.percent ?? Number.POSITIVE_INFINITY,
        onSelectShop: options.onSelectShop,
        onOpenGroup: options.onOpenGroup,
    });
    // The Players layer off: none follow the feed
    const players = content.players ? createShopMapPlayers({
        map,
        worldId,
        center,
        tiles,
        signal,
        feed: options.feed,
        dialog: elements.dialog,
        coordsElement: elements.coords,
        // The results map is about its shops: players go beneath them. One shop alone (a route stop, a flip):
        // a player standing at it goes over its dot, so pressing the player selects the player
        zIndexOffset: content.playersOverShops ? Z_OVER_SHOP_DOTS : Z_BELOW_SHOP_DOTS,
        onPlayerClick: options.onPlayerClick,
    }) : NO_PLAYERS;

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
        options.onEnd(map);
    }, { once: true });
    return { map, markers, players };
}
