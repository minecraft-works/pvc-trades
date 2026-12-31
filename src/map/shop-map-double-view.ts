/**
 * Secondary Nether pane for Double map view (side-by-side Overworld + Nether).
 * Manages the secondary Leaflet session on `#map-pane-secondary`, 8:1 camera
 * sync with the primary Overworld map, and cross-pane selection/deselection.
 *
 * @module map/shop-map-double-view
 */

import type * as L from 'leaflet';

import type { BookmarkDraft, BookmarkItem } from '../bookmarks/bookmark-item.js';
import { WORLDS } from '../constants/game.js';
import { shouldDisableAnimations } from '../rendering/animations.js';
import { mapCoordsAcrossWorlds, syncCameraAcrossWorlds } from './dual-map-sync.js';
import { moveAsApp, onUserMove, setViewAsApp, setViewDuringSync } from './map-camera.js';
import { fromLeafletCoordsRelative, getWorldMaxSpan, toLeafletCoordsRelative } from './map-math.js';
import { placeOf } from './map-view-entry.js';
import type { PlayerFeed } from './player-feed.js';
import type { ResultShop } from './result-shops.js';
import { addNearbyCircle, fitResults, getResultsCenter, readMapLook, type ResultsMapView } from './results-map.js';
import type { ShopSelection } from './shop-map-groups.js';
import type { MapContextInfoDeps } from './shop-map-info.js';
import { deselect, type MapDialogState, resolveSelectedTarget, restoreRestingCoords } from './shop-map-selection-view.js';
import { type MapElements, type MapSession, type SessionContent, startMapSession } from './shop-map-session-view.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';
import { getWorldId } from './worlds.js';

/** Modifier class applied to `#map-dialog` while Double view is active */
const DOUBLE_VIEW_CLASS = 'map-dialog--double';

/** Inputs needed to sync the secondary Nether pane with the primary map */
export interface DoubleMapSyncOptions {
    readonly elements: MapElements;
    readonly view: ResultsMapView;
    readonly shops: readonly ResultShop[];
    readonly feed: PlayerFeed | undefined;
    readonly inPage: boolean;
    readonly maxSpanBlocks: number;
    readonly primarySession: MapSession;
    readonly primaryCenter: CenterTile;
    readonly showShop: (shop: ResultShop) => void;
    readonly onSelectShop: (shop: ResultShop, selection: ShopSelection) => void;
    readonly onGroundClick: () => void;
    readonly onPlayerClick: (name: string) => void;
    readonly onBookmarkClick?: ((bookmark: BookmarkItem) => void) | undefined;
    readonly onAddBookmark?: ((draft: BookmarkDraft) => void) | undefined;
    readonly getSelectedTarget?: ((session: MapSession) => ReturnType<typeof resolveSelectedTarget>) | undefined;
    readonly contextInfo?: MapContextInfoDeps | undefined;
    readonly restoreCoords: () => void;
}

/** Controller for the secondary Nether pane in Double map view */
export interface DoubleMapController {
    /** Start, update, or tear down the secondary pane to match `view.doubleView` */
    readonly sync: (options: DoubleMapSyncOptions) => void;
    /** Select a shop dot on the secondary pane */
    readonly selectShop: (shop: ResultShop, pan: boolean) => void;
    /** Select a player on the secondary pane */
    readonly selectPlayer: (name: string) => void;
    /** Select (or clear) a bookmark on the secondary pane */
    readonly selectBookmark: (id: string | undefined, pan?: boolean) => void;
    /** Clear any selected shop dot, player or bookmark on the secondary pane */
    readonly deselect: () => void;
    /** Fit the secondary pane to the Nether's results */
    readonly fit: (view: ResultsMapView) => void;
    /** Invalidate Leaflet's cached size (e.g. after fullscreen toggle) */
    readonly invalidate: () => void;
    /** Tear down the secondary session and hide its pane */
    readonly dispose: (elements?: MapElements) => void;
}

/** One side of the 8:1 camera link */
interface LinkedPane {
    readonly session: MapSession;
    readonly pane: HTMLElement;
    readonly worldId: string;
    readonly center: CenterTile;
}

/** Mutable runtime state held by one {@link DoubleMapController} */
interface DoubleMapState {
    session: MapSession | undefined;
    controller: AbortController | undefined;
    center: CenterTile | undefined;
    lastElements: MapElements | undefined;
}

/**
 * Mirror `source`'s camera view onto `target` at the 8:1 Overworld ↔ Nether scale.
 * Uses `setViewAsApp` so the target's `onUserMove` listener ignores the mirrored move.
 * @param source - Pane whose camera just moved
 * @param target - Pane to mirror onto
 * @param duringDrag - True while dragging so secondary `moveend` work defers until drag end
 * @returns True when the target map's view actually moved
 */
function mirrorCamera(source: LinkedPane, target: LinkedPane, duringDrag = false): boolean {
    const look = readMapLook(source.session.map, source.worldId, source.center);
    const synced = syncCameraAcrossWorlds(look, source.worldId, target.worldId, {
        min: target.session.map.getMinZoom(),
        max: target.session.map.getMaxZoom(),
    });
    const latLng = toLeafletCoordsRelative(synced.x, synced.z, target.center.tileX, target.center.tileZ, TILE_CONFIG.tileSize);
    return duringDrag ? setViewDuringSync(target.session.map, latLng, synced.zoom) : setViewAsApp(target.session.map, latLng, synced.zoom);
}

/**
 * Mirror a zoom animation's logical target pose once from `source` to `target`,
 * letting both Leaflet views run their native CSS zoom animation in parallel
 * without updating the camera model on every animation frame.
 * @param source - Pane starting a user zoom animation
 * @param target - Pane to animate in parallel
 * @param event - Leaflet `zoomanim` target center and zoom
 */
function mirrorZoomAnimation(source: LinkedPane, target: LinkedPane, event: L.ZoomAnimEvent): void {
    const { x, z } = fromLeafletCoordsRelative(event.center.lat, event.center.lng, source.center.tileX, source.center.tileZ, TILE_CONFIG.tileSize);
    const synced = syncCameraAcrossWorlds({ x, z, zoom: event.zoom }, source.worldId, target.worldId, {
        min: target.session.map.getMinZoom(),
        max: target.session.map.getMaxZoom(),
    });
    const latLng = toLeafletCoordsRelative(synced.x, synced.z, target.center.tileX, target.center.tileZ, TILE_CONFIG.tileSize);
    const animate = !shouldDisableAnimations();
    moveAsApp(target.session.map, () => target.session.map.setView(latLng, synced.zoom, { animate }));
}

/**
 * Bind bidirectional 8:1 camera sync between two panes until `signal` aborts.
 * Pans track frame-by-frame; zooms pass the single target pose on `zoomanim` so
 * both views animate smoothly in parallel.
 * @param primary - Overworld pane
 * @param secondary - Nether pane
 * @param signal - Stops syncing when aborted
 */
function bindCameraSync(primary: LinkedPane, secondary: LinkedPane, signal: AbortSignal): void {
    let driver: LinkedPane | undefined;
    let zoomAnimating = false;
    let deferredSync = false;
    const wire = (source: LinkedPane, target: LinkedPane): (() => void) => {
        const stopUser = onUserMove(source.session.map, () => { driver = source; });
        const onZoomAnim = (event: L.ZoomAnimEvent): void => {
            if (driver !== source) { return; }
            zoomAnimating = true;
            mirrorZoomAnimation(source, target, event);
        };
        const onZoomEnd = (): void => {
            if (driver === source) { zoomAnimating = false; }
        };
        const onMove = (): void => {
            if (driver === source && !zoomAnimating && mirrorCamera(source, target, true)) { deferredSync = true; }
        };
        const onEnd = (): void => {
            if (driver !== source) { return; }
            if (!zoomAnimating) {
                const moved = mirrorCamera(source, target, false);
                if (!moved && deferredSync) { target.session.map.fire('moveend'); }
            }
            driver = undefined;
            zoomAnimating = false;
            deferredSync = false;
        };
        source.session.map.on('zoomanim', onZoomAnim);
        source.session.map.on('zoomend', onZoomEnd);
        source.session.map.on('move', onMove);
        source.session.map.on('moveend', onEnd);
        return () => {
            stopUser();
            source.session.map.off('zoomanim', onZoomAnim);
            source.session.map.off('zoomend', onZoomEnd);
            source.session.map.off('move', onMove);
            source.session.map.off('moveend', onEnd);
        };
    };
    const unwirePrimary = wire(primary, secondary);
    const unwireSecondary = wire(secondary, primary);
    signal.addEventListener('abort', () => {
        unwirePrimary();
        unwireSecondary();
    }, { once: true });
}

/**
 * Create a hidden shadow cursor element inside a map pane.
 * @param pane - Host map pane
 * @returns The created cursor element
 */
function createShadowCursor(pane: HTMLElement): HTMLElement {
    const element = document.createElement('div');
    element.className = 'map-shadow-cursor';
    element.setAttribute('aria-hidden', 'true');
    element.hidden = true;
    pane.append(element);
    return element;
}

/**
 * Show a shadow cursor in the opposite pane at the 8:1 corresponding coordinate
 * whenever the pointer moves over either pane.
 * @param primary - Overworld pane
 * @param secondary - Nether pane
 * @param signal - Removes cursors and listeners when aborted
 */
function bindShadowCursors(primary: LinkedPane, secondary: LinkedPane, signal: AbortSignal): void {
    const primaryCursor = createShadowCursor(primary.pane);
    const secondaryCursor = createShadowCursor(secondary.pane);
    const wire = (source: LinkedPane, target: LinkedPane, targetCursor: HTMLElement): (() => void) => {
        const onMove = (event: L.LeafletMouseEvent): void => {
            const world = fromLeafletCoordsRelative(event.latlng.lat, event.latlng.lng, source.center.tileX, source.center.tileZ, TILE_CONFIG.tileSize);
            const mapped = mapCoordsAcrossWorlds(world.x, world.z, source.worldId, target.worldId);
            const point = target.session.map.latLngToContainerPoint(
                toLeafletCoordsRelative(mapped.x, mapped.z, target.center.tileX, target.center.tileZ, TILE_CONFIG.tileSize),
            );
            const size = target.session.map.getSize();
            const inView = point.x >= 0 && point.x <= size.x && point.y >= 0 && point.y <= size.y;
            targetCursor.hidden = !inView;
            if (inView) { targetCursor.style.transform = `translate3d(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px, 0)`; }
        };
        const hide = (): void => { targetCursor.hidden = true; };
        source.session.map.on('mousemove', onMove);
        source.session.map.on('mouseout', hide);
        target.session.map.on('zoomstart', hide);
        return () => {
            source.session.map.off('mousemove', onMove);
            source.session.map.off('mouseout', hide);
            target.session.map.off('zoomstart', hide);
            targetCursor.remove();
        };
    };
    const unwirePrimary = wire(primary, secondary, secondaryCursor);
    const unwireSecondary = wire(secondary, primary, primaryCursor);
    signal.addEventListener('abort', () => {
        unwirePrimary();
        unwireSecondary();
    }, { once: true });
}

/**
 * Build the secondary Nether pane's `SessionContent`.
 * @param options - Sync options
 * @param center - Nether centre tile
 * @returns Session content for the Nether pane
 */
function buildNetherContent(options: DoubleMapSyncOptions, center: CenterTile): SessionContent {
    const { view, shops, maxSpanBlocks, primarySession, primaryCenter, showShop } = options;
    const hasNetherResults = shops.some(shop => getWorldId(shop.world) === WORLDS.NETHER) || view.nearby !== undefined;
    return {
        center,
        shops,
        maxSpanBlocks,
        showShop,
        worldId: WORLDS.NETHER,
        selected: undefined,
        playersOverShops: false,
        players: view.playersOff !== true,
        bookmarks: view.bookmarks,
        selectedBookmarkId: view.selectedBookmarkId,
        setView: (map) => {
            if (hasNetherResults) {
                fitResults(map, view, WORLDS.NETHER, center);
                return;
            }
            const look = readMapLook(primarySession.map, WORLDS.OVERWORLD, primaryCenter);
            const synced = syncCameraAcrossWorlds(look, WORLDS.OVERWORLD, WORLDS.NETHER, {
                min: map.getMinZoom(),
                max: map.getMaxZoom(),
            });
            const latLng = toLeafletCoordsRelative(synced.x, synced.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
            setViewAsApp(map, latLng, synced.zoom);
        },
        overlay: map => addNearbyCircle(map, view, WORLDS.NETHER, center),
    };
}

/**
 * Dispose any active secondary session and hide the secondary pane.
 * @param state - Mutable double-map state
 * @param elements - Map dialog elements (falls back to last known elements)
 */
function disposeSecondary(state: DoubleMapState, elements: MapElements | undefined = state.lastElements): void {
    const wasActive = state.controller !== undefined || elements?.dialog.classList.contains(DOUBLE_VIEW_CLASS) === true;
    state.controller?.abort();
    state.controller = undefined;
    state.session = undefined;
    state.center = undefined;
    if (elements) {
        elements.dialog.classList.remove(DOUBLE_VIEW_CLASS);
        if (elements.secondaryPane) { elements.secondaryPane.hidden = true; }
    }
    if (wasActive) { state.lastElements = elements; }
}

/**
 * Whether Double view is active and has the DOM elements and player feed needed to run
 * @param options - Sync options
 * @returns The secondary pane, container and feed, or undefined when Double view is inactive
 */
function activeDoubleTarget(options: DoubleMapSyncOptions): { readonly pane: HTMLElement; readonly container: HTMLElement; readonly feed: PlayerFeed } | undefined {
    const { elements, view, inPage, feed } = options;
    if (!inPage || view.doubleView !== true || !elements.secondaryPane || !elements.secondaryContainer || !feed) { return undefined; }
    return { pane: elements.secondaryPane, container: elements.secondaryContainer, feed };
}

/**
 * Sync the secondary Nether pane to match `options.view.doubleView`.
 * @param state - Mutable double-map state
 * @param options - Sync options
 */
function syncSecondary(state: DoubleMapState, options: DoubleMapSyncOptions): void {
    const { elements, view, primarySession, primaryCenter } = options;
    state.lastElements = elements;
    const active = activeDoubleTarget(options);
    if (!active) {
        const wasDouble = elements.dialog.classList.contains(DOUBLE_VIEW_CLASS);
        disposeSecondary(state, elements);
        if (wasDouble) { primarySession.map.invalidateSize({ animate: false }); }
        return;
    }
    const enteringDouble = !elements.dialog.classList.contains(DOUBLE_VIEW_CLASS);
    elements.dialog.classList.add(DOUBLE_VIEW_CLASS);
    active.pane.hidden = false;
    if (enteringDouble) { primarySession.map.invalidateSize({ animate: false }); }

    const targetCenter = state.center ?? getResultsCenter(view, WORLDS.NETHER);
    const content = buildNetherContent(options, targetCenter);
    if (state.session && state.controller && !state.controller.signal.aborted) {
        state.session.show(content);
        return;
    }

    const controller = new AbortController();
    state.controller = controller;
    state.center = targetCenter;
    const { signal } = controller;
    const session = startMapSession(elements, content, {
        signal,
        feed: active.feed,
        target: { container: active.container, pane: active.pane },
        onSelectShop: options.onSelectShop,
        onGroundClick: options.onGroundClick,
        onPlayerClick: options.onPlayerClick,
        onBookmarkClick: options.onBookmarkClick,
        onAddBookmark: options.onAddBookmark,
        getSelectedTarget: options.getSelectedTarget,
        contextInfo: options.contextInfo,
        restoreCoords: options.restoreCoords,
        onEnd: (map) => { if (state.session?.map === map) { state.session = undefined; } },
    });
    state.session = session;
    const primaryPane: LinkedPane = { session: primarySession, pane: elements.primaryPane ?? elements.dialog, worldId: WORLDS.OVERWORLD, center: primaryCenter };
    const secondaryLinked: LinkedPane = { session, pane: active.pane, worldId: WORLDS.NETHER, center: targetCenter };
    bindCameraSync(primaryPane, secondaryLinked, signal);
    bindShadowCursors(primaryPane, secondaryLinked, signal);
}

/** Dependencies from the shop map dialog needed to wire secondary-pane interactions */
export interface DoubleMapDialogHost {
    readonly state: MapDialogState;
    readonly doubleMap: DoubleMapController;
    readonly feed: PlayerFeed | undefined;
    readonly worldMaxSpan: Readonly<Record<string, number | undefined>> | undefined;
    readonly contextInfo: MapContextInfoDeps;
    readonly step: (entry: { readonly shop?: ReturnType<typeof placeOf> | undefined }) => void;
    readonly showShop: (shop: ResultShop) => void;
    readonly openPlaced: (shop: ResultShop) => boolean;
    readonly onBookmarkClick?: ((bookmark: BookmarkItem) => void) | undefined;
    readonly onAddBookmark?: ((draft: BookmarkDraft) => void) | undefined;
}

/**
 * Sync the secondary Nether pane in Double view (or dispose it in Single / modal view),
 * wiring cross-pane selection, ground deselect, and player clicks against the dialog state.
 * @param host - Dialog state, controller and callbacks
 * @param target - Current primary session, elements, view and shops
 * @param target.elements - Map dialog elements
 * @param target.view - Current results map view
 * @param target.shops - Current spots on the map
 * @param target.inPage - Whether the map is the in-page Map view
 * @param target.session - Primary map session
 * @param target.center - Primary map centre tile
 */
export function syncDoublePane(
    host: DoubleMapDialogHost,
    target: { readonly elements: MapElements; readonly view: ResultsMapView; readonly shops: readonly ResultShop[]; readonly inPage: boolean; readonly session: MapSession; readonly center: CenterTile },
): void {
    const { state, doubleMap, feed } = host;
    const { elements, view, shops, inPage, session, center } = target;
    doubleMap.sync({
        elements, view, shops, feed, inPage,
        maxSpanBlocks: getWorldMaxSpan(WORLDS.NETHER, host.worldMaxSpan),
        primarySession: session,
        primaryCenter: center,
        showShop: host.showShop,
        onSelectShop: (shop, { pan }) => {
            if (shop.draw && (!pan || host.openPlaced(shop))) { return; }
            state.session?.markers.deselect();
            state.session?.players.select(undefined);
            state.session?.bookmarks?.select(undefined);
            state.selected = shop;
            state.player = undefined;
            state.bookmark = undefined;
            host.showShop(shop);
            doubleMap.selectShop(shop, pan);
            if (inPage) { host.step({ shop: placeOf(shop) }); }
        },
        onGroundClick: () => {
            const { shown } = state;
            if (!shown || (state.selected === undefined && state.player === undefined && state.bookmark === undefined)) { return; }
            doubleMap.deselect();
            if (inPage) { host.step({}); }
            deselect(state, shown);
        },
        onPlayerClick: (name) => {
            state.selected = undefined;
            state.bookmark = undefined;
            state.player = name;
            state.session?.bookmarks?.select(undefined);
            state.session?.markers.deselect();
            state.session?.players.select(undefined);
            doubleMap.selectPlayer(name);
        },
        onBookmarkClick: host.onBookmarkClick,
        onAddBookmark: host.onAddBookmark,
        getSelectedTarget: secondarySession => resolveSelectedTarget(state, secondarySession),
        contextInfo: host.contextInfo,
        restoreCoords: () => { restoreRestingCoords(state, elements); },
    });
}

/**
 * Create the controller for the Double map view's secondary Nether pane.
 * @returns Controller with sync, selection, fit, invalidate, and dispose methods
 */
export function createDoubleMapController(): DoubleMapController {
    const state: DoubleMapState = { session: undefined, controller: undefined, center: undefined, lastElements: undefined };
    return {
        sync: (options) => { syncSecondary(state, options); },
        selectShop: (shop, pan) => {
            if (!state.session) { return; }
            state.session.bookmarks?.select(undefined);
            state.session.players.select(undefined);
            state.session.markers.select(shop);
            if (pan) { moveAsApp(state.session.map, () => state.session?.map.panTo(state.session.markers.pin.getLatLng())); }
        },
        selectPlayer: (name) => {
            if (!state.session) { return; }
            state.session.bookmarks?.select(undefined);
            state.session.markers.deselect();
            state.session.players.select(name);
        },
        selectBookmark: (id, pan = false) => {
            state.session?.bookmarks?.select(id, pan);
        },
        deselect: () => {
            state.session?.bookmarks?.select(undefined);
            state.session?.markers.deselect();
            state.session?.players.select(undefined);
        },
        fit: (view) => {
            if (state.session && state.center) { fitResults(state.session.map, view, WORLDS.NETHER, state.center); }
        },
        invalidate: () => { state.session?.map.invalidateSize({ animate: false }); },
        dispose: (elements) => { disposeSecondary(state, elements); },
    };
}
