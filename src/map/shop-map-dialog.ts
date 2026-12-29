/**
 * Shop Map Dialog Module
 *
 * The results map (ADR-043): the shops of the current results, player shops
 * white and admin shops black, with the Nearby circle, one world at a time, players
 * faint beneath the shops. The Map view shows it in the page (ADR-058),
 * fitted to the results (its tab) or on one shop, selected (a clicked row);
 * a modal shows one shop alone (a flip, a route stop).
 * Each time the dialog opens (or switches world) it starts a map session
 * (map, tiles, markers, live players); closing the dialog ends it:
 * listeners, the player feed and the frame loop stop and the map is
 * removed, so nothing keeps running or piles up across openings.
 *
 * @module map/shop-map-dialog
 */

import type * as L from 'leaflet';

import { loadOnceKeeping } from '../app/load-once.js';
import type { BookmarkDraft, BookmarkItem } from '../bookmarks/bookmark-item.js';
import { WORLDS } from '../constants/game.js';
import { showInPage } from '../dialogs/dialog-utilities.js';
import { toastLoadFailure } from '../rendering/toast.js';
import type { ShopFilter } from '../search/shop-filter.js';
import type { ShopSummary } from '../search/shop-summary.js';
import { getTileCoords } from '../tile-coords.js';
import type { ShopPlace } from '../views/views.js';
import { loadLeaflet } from './leaflet.js';
import type { LayersMenuDependencies } from './map-layers-view.js';
import { getWorldMaxSpan } from './map-math.js';
import { type MapLook, type MapViewEntry, placeOf, readMapViewEntry } from './map-view-entry.js';
import type { PlayerFeed } from './player-feed.js';
import { loadPlayerFeed } from './player-feed-loader.js';
import { countShopsPerWorld, pickStartWorld, type PlacedMark, type ResultShop, type ShopPosition, toShopWithoutResults } from './result-shops.js';
import { addNearbyCircle, describeResults, fitResults, focusResultShop, getResultsCenter, restoreMapLook, type ResultsMapView, spotsOf } from './results-map.js';
import { type MapFocusTarget, mergeFocusedBookmark, mergeFocusedPlaces, selectMapBookmark } from './shop-map-bookmarks-view.js';
import { createDoubleMapController, type DoubleMapController, syncDoublePane } from './shop-map-double-view.js';
import { renderPlayerInfo, renderResultShopInfo } from './shop-map-info.js';
import { clearBookmarkHighlight, deselect, looksAt, type MapDialogState, offerNextWorld, readLook, readView, restoreEntry, restoreRestingCoords, selectShop, setupCloseButton } from './shop-map-selection-view.js';
import { findMapElements, type MapElements, type MapSession, type SessionContent, startMapSession } from './shop-map-session-view.js';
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
    /** Get app config (squaremap refresh interval and per-world max zoom-out span) */
    getConfig: () => { squaremap: { playerRefreshMs: number; worldMaxSpan?: Readonly<Record<string, number | undefined>> | undefined } };
    /** Shop name, owner and trade count at a location */
    getShopSummary: (x: number, y: number, z: number, world: string) => ShopSummary | undefined;
    /** Shops of a player, if they have any */
    getOwnerSummary: (player: string) => ShopSummary | undefined;
    /** Show the results for one shop (the map dialog closes first) */
    showShopTrades: (filter: ShopFilter) => void;
    /** The shops of the current results, for the results map; with a focus, also the shop there */
    getResultsView: (focus?: ShopPosition) => ResultsMapView;
    /** Label and icon drawer for a clicked trade row's pin on a modal shop map */
    getTradePin?: (tradeKey: string) => { readonly label: string; readonly draw: PlacedMark['draw'] } | undefined;
    /** A step on the Map view's map Back undoes (a shop picked, the shop put away): a history entry with what it shows */
    step: (entry: MapStep) => void;
    /** Where the Map view's map looks now and the shop selected, kept in its history entry (zooming and moving are no steps) */
    note: (shown: MapViewEntry) => void;
    /** Close the map opened as a modal (its ✕): Back, ending its history entry */
    closeModal: () => void;
    /** Load the items of the Map view's gallery layers for the search now; false when a later load took over */
    loadLayers: () => Promise<boolean>;
    /** The gallery views with a layer on the Map view, for its Layers menu */
    galleryLayers: LayersMenuDependencies['galleries'];
    /** Whether the Map view shows: a map that loaded its layers after the view was left stays closed */
    inView: () => boolean;
    /** Open the Bookmarks dialog prefilled from a map right-click */
    onAddBookmark?: (draft: BookmarkDraft) => void;
    /** Open an existing bookmark in the Bookmarks dialog for editing */
    onEditBookmark?: (bookmark: BookmarkItem) => void;
    /** Disable (hide) a bookmark from map and in-game */
    onDisableBookmark?: (bookmark: BookmarkItem) => void;
}

/** What a step on the Map view's map shows: the shop selected, by its place */
export interface MapStep {
    readonly shop?: ShopPlace | undefined;
}

/** Where the Map view opens again */
export interface ResultsViewRequest {
    /** A shop to show (a row's): selected, brought into sight */
    readonly shop?: ShopPosition | undefined;
    /** A specific item to focus on the Map view (shop, bookmark, or placed collectable/art) */
    readonly target?: MapFocusTarget | undefined;
    /**
     * Look where the map looks (or looked when it last showed), the shop
     * selected then selected again wherever it is; else fitted to the
     * results. Read when the map is drawn, once its layers are in: a move
     * made meanwhile is kept, not undone
     */
    readonly keep: boolean;
}

/** Where a map looks again, and whether the shop selected comes into sight there */
interface LookAgain {
    readonly look?: MapLook | undefined;
    /** Bring the shop selected into the middle when out of sight (a row's shop); else it stays where it is */
    readonly reveal?: boolean;
}

/** What the Map view's map shows once its layers are in: the target to focus, and where to look */
interface InPagePlace {
    readonly target: MapFocusTarget | undefined;
    readonly at: LookAgain;
}

/** Handler returned by factory */
export interface ShopMapDialogHandler {
    /** Show the map of the current results in the page, not as a modal (ADR-058); optionally focused on a shop, bookmark, or placed item(s) */
    showResultsView: (request: ResultsViewRequest) => void;
    /** Back or Forward within the Map view: look where the entry's map looked, with its shop selected and its group spread */
    restoreResultsView: (entry: unknown) => void;
    /** Get the current Leaflet map instance (for testing) */
    getMap: () => L.Map | undefined;
}

/** What the map shows across its worlds */
interface MapContent {
    /** The results, or only the focused shop */
    readonly view: ResultsMapView;
    /** The shop or placed item the map opened on: selected whenever its world shows */
    readonly focus: ResultShop | undefined;
    /** A bookmark the map opened on: focused and highlighted */
    readonly focusBookmark?: BookmarkItem | undefined;
    /** Shops with a dot: the results', plus the focused shop when it isn't among them */
    readonly shops: readonly ResultShop[];
    readonly title: string;
    /** One shop alone: the players stack over its dot, so one standing at it is pressed, not the shop (the results map keeps its shops on top) */
    readonly playersOverShops?: boolean;
}

/**
 * Show a shop of the results map: its coordinates, and its pill with its matching trades
 * @param elements - Map dialog elements
 * @param deps - The dialog's dependencies
 * @param view - The shops of the results
 * @param shop - The shop
 */
function showResultShop(elements: MapElements, deps: ShopMapDialogDependencies, view: ResultsMapView, shop: ResultShop): void {
    elements.coords.textContent = `${getWorldDisplayName(shop.world)}: ${shop.x}, ${shop.y}, ${shop.z}`;
    elements.coords.classList.remove('hidden');
    if (elements.shopInfo) {
        const summary = deps.getShopSummary(shop.x, shop.y, shop.z, shop.world);
        renderResultShopInfo(elements.shopInfo, shop, summary, { onShowTrades: deps.showShopTrades, getDeviation: view.getDeviation });
    }
}

/**
 * Update the bottom resting coordinates / info banner for the shown world
 * @param elements - Map dialog elements
 * @param deps - The dialog's dependencies
 * @param target - Current world, selection and in-page state
 * @param target.view - The shops of the results
 * @param target.worldId - World being shown
 * @param target.selected - Selected shop in this world, if any
 * @param target.focusBookmark - Focused bookmark in this world, if any
 * @param target.inPage - Whether shown in-page (Map view)
 */
function showRestingBanner(elements: MapElements, deps: ShopMapDialogDependencies, target: { readonly view: ResultsMapView; readonly worldId: string; readonly selected: ResultShop | undefined; readonly focusBookmark: BookmarkItem | undefined; readonly inPage: boolean }): void {
    const { view, worldId, selected, focusBookmark, inPage } = target;
    if (selected) { showResultShop(elements, deps, view, selected); return; }
    if (focusBookmark) { elements.coords.textContent = `${getWorldDisplayName(focusBookmark.world)}: ${String(focusBookmark.x)}, ${String(focusBookmark.y)}, ${String(focusBookmark.z)}`; elements.coords.classList.remove('hidden'); return; }
    elements.coords.textContent = inPage ? '' : describeResults(view, worldId);
    elements.coords.classList.toggle('hidden', inPage);
    elements.shopInfo?.classList.add('hidden');
}

/**
 * What one world of the map shows: on the focused shop (selected) in its
 * world, else fitted to the world's shops. Shows the selected shop's
 * details, or hides the bottom coordinates until hovered on the Map view.
 * @param elements - Map dialog elements
 * @param deps - The dialog's dependencies
 * @param content - What the map shows
 * @param worldId - World to show
 * @param at - Where the Map view's map looked before, to look there again; the centre tile of a map that stays (its content changes in place) and whether it is in-page
 * @returns The session's content
 */
function showWorld(elements: MapElements, deps: ShopMapDialogDependencies, content: MapContent, worldId: string, at: LookAgain & { readonly center?: CenterTile | undefined; readonly inPage: boolean }): SessionContent {
    const { view, focus, focusBookmark } = content;
    const { look, inPage } = at;
    if (elements.title) { elements.title.textContent = content.title; elements.title.classList.toggle('hidden', content.title === ''); }
    elements.dialog.querySelector('.map-legend')?.classList.toggle('hidden', view.unjudged === true || view.shopsOff === true);
    const selected = focus && getWorldId(focus.world) === worldId ? focus : undefined;
    const activeBookmark = focusBookmark && getWorldId(focusBookmark.world) === worldId ? focusBookmark : undefined;
    const anchor = selected ?? activeBookmark;
    const center = at.center ?? (anchor ? getTileCoords(anchor.x, anchor.z, TILE_CONFIG.tileSize) : getResultsCenter(view, worldId));
    showRestingBanner(elements, deps, { view, worldId, selected, inPage, focusBookmark: activeBookmark });
    return {
        worldId,
        selected,
        shops: content.shops,
        playersOverShops: content.playersOverShops === true,
        players: view.playersOff !== true,
        bookmarks: view.bookmarks,
        selectedBookmarkId: view.selectedBookmarkId,
        maxSpanBlocks: getWorldMaxSpan(worldId, deps.getConfig().squaremap.worldMaxSpan),
        center: { tileX: center.tileX, tileZ: center.tileZ },
        showShop: (shop) => { showResultShop(elements, deps, view, shop); },
        setView: (map) => {
            if (look?.worldId === worldId) {
                restoreMapLook(map, look, center, at.reveal === true ? selected : undefined);
            } else if (anchor) {
                focusResultShop(map, selected ?? toShopWithoutResults({ ...anchor, shopName: undefined, shopOwner: undefined }), center);
            } else {
                fitResults(map, view, worldId, center);
            }
        },
        overlay: map => addNearbyCircle(map, view, worldId, center),
    };
}

/**
 * The shop at a location as the map shows it, without results
 * @param deps - The dialog's dependencies
 * @param position - Its location
 * @returns The shop with its name and owner, if known
 */
function shopAt(deps: ShopMapDialogDependencies, position: ShopPosition): ResultShop {
    const summary = deps.getShopSummary(position.x, position.y, position.z, position.world);
    return toShopWithoutResults({ ...position, shopName: summary?.shopName, shopOwner: summary?.shopOwner });
}

/**
 * The results map on a shop among the current results (a row)
 * @param deps - The dialog's dependencies
 * @param position - The shop's location
 * @returns The results, with the shop focused
 */
function resultsAround(deps: ShopMapDialogDependencies, position: ShopPosition): MapContent {
    const view = deps.getResultsView(position);
    const focus = view.focused ?? shopAt(deps, position);
    // A shop not among the results (or the Shops layer off) still gets its dot and its world
    const spots = spotsOf(view);
    const shops = spots.includes(focus) ? spots : [...spots, focus];
    return { view, focus, shops, title: '' };
}

function resultsForTarget(deps: ShopMapDialogDependencies, target: MapFocusTarget): { content: MapContent; worldId: string } {
    if (target.kind === 'shop') {
        return { content: resultsAround(deps, target.shop), worldId: getWorldId(target.shop.world) };
    }
    const baseView = deps.getResultsView();
    if (target.kind === 'bookmark') {
        const view: ResultsMapView = {
            ...baseView,
            bookmarks: mergeFocusedBookmark(baseView.bookmarks, target.bookmark),
            selectedBookmarkId: target.bookmark.id,
        };
        return { content: { view, focus: undefined, focusBookmark: target.bookmark, shops: spotsOf(view), title: '' }, worldId: getWorldId(target.bookmark.world) };
    }
    const { placed, focused } = mergeFocusedPlaces(baseView.placed, target.places, target.draw);
    const primary = focused[0];
    const focus = focused.length === 1 ? primary : undefined;
    const view: ResultsMapView = { ...baseView, placed, ...(focused.length > 1 && { places: true as const }) };
    const worldId = primary ? getWorldId(primary.world) : pickStartWorld(countShopsPerWorld(spotsOf(view)), view.nearby?.origin.world);
    return { content: { view, focus, shops: spotsOf(view), title: '' }, worldId };
}

/** The Map view's Layers menu (ADR-058 §2a): its own small chunk, loaded with the Map view's first map; a modal map has none */
const layersMenu = loadOnceKeeping(async () => import('./map-layers-view.js'));
const failedLayersMenu = toastLoadFailure('the map\u2019s Layers menu');

/**
 * Show the Layers menu on the Map view's map, once its code is in; hide it on a modal map
 * @param host - The menu's element, if the page has it
 * @param menu - The galleries, the map's redraw and whether the Map view's map still shows; false on a modal map
 */
function placeLayersMenu(host: HTMLElement | null, menu: false | (LayersMenuDependencies & { readonly shows: () => boolean })): void {
    if (!host) { return; }
    if (!menu) {
        host.hidden = true;
        layersMenu.loaded()?.hideLayersMenu(host);
        return;
    }
    layersMenu.use((loaded) => {
        if (menu.shows()) { loaded.showLayersMenu(host, menu); }
    }, failedLayersMenu);
}

/**
 * The map of the current results, on the world with the most of them (or the Nearby filter's)
 * @param deps - The dialog's dependencies
 * @returns What it shows, and the world to show first
 */
function allResults(deps: ShopMapDialogDependencies): { content: MapContent; worldId: string } {
    const view = deps.getResultsView();
    const shops = spotsOf(view);
    const content = { shops, view, focus: undefined, title: '' };
    return { content, worldId: pickStartWorld(countShopsPerWorld(shops), view.nearby?.origin.world) };
}

/**
 * Create shop map dialog handler
 * @param deps - External dependencies injected from main.ts
 * @returns Handler with open/close functions for the shop map dialog
 */
export function createShopMapDialogHandler(deps: ShopMapDialogDependencies): ShopMapDialogHandler {
    const state: MapDialogState = { session: undefined, sessionController: undefined, showNextWorld: undefined, shown: undefined, selected: undefined, player: undefined, bookmark: undefined, last: { look: undefined, shop: undefined } };
    const doubleMap = createDoubleMapController();
    let activeFeed: PlayerFeed | undefined;
    let pendingLayers: Promise<void> = Promise.resolve();

    /**
     * Show one world of the map; the world toggle offers the next world
     * @param elements - Map dialog elements
     * @param content - What the map shows
     * @param worldId - World to show
     * @param inPage - In the page (the Map view), not as a modal
     * @param at - Where the map looked before, to look there again
     */
    function showResultsWorld(elements: MapElements, content: MapContent, worldId: string, inPage: boolean, at: LookAgain = {}): void {
        const shownWorldId = inPage && content.view.doubleView === true ? WORLDS.OVERWORLD : worldId;
        const next = offerNextWorld(elements.worldToggle, content.shops, shownWorldId, { inPage, doubleView: content.view.doubleView === true }, () => { state.showNextWorld?.(); });
        state.showNextWorld = next === undefined ? undefined : () => { showResultsWorld(elements, content, next, inPage); };
        const live = inPage ? liveSession(state, shownWorldId) : undefined;
        const sessionContent = showWorld(elements, deps, content, shownWorldId, { ...at, center: live && state.shown?.content.center, inPage });
        readLook(state);
        state.shown = { content: sessionContent, view: content.view, elements, inPage };
        placeLayersMenu(elements.layers, inPage && {
            galleries: deps.galleryLayers,
            redraw: () => { showInPage(() => ({ target: state.selected ? { kind: 'shop', shop: state.selected } : undefined, at: { look: readLook(state) } })); },
            fit: () => {
                void pendingLayers.then(() => {
                    const { shown, session } = state;
                    if (shown?.inPage && session) {
                        fitResults(session.map, shown.view, shown.content.worldId, shown.content.center);
                        doubleMap.fit(shown.view);
                    }
                });
            },
            shows: () => state.shown?.inPage === true,
        });
        const sync = (feed: PlayerFeed | undefined, session: MapSession): void => {
            syncDoubleForDialog({ state, deps, doubleMap, feed }, { elements, content, inPage, session, center: sessionContent.center });
            if (content.focusBookmark) {
                selectMapBookmark({ state, elements, doubleMap, onEdit: deps.onEditBookmark, onDisable: deps.onDisableBookmark }, content.focusBookmark);
            }
        };
        if (live) {
            showInSession({ state, deps, elements }, live, sessionContent, at.look);
            sync(activeFeed, live);
        } else {
            openSession({ state, deps, elements, inPage, doubleMap, content: sessionContent, onStarted: (feed, session) => { activeFeed = feed; sync(feed, session); } });
        }
    }

    /**
     * Show the Map view's map once the layers' items are in (the map is
     * fitted to them too): on a shop, selected, or the results. Where it
     * looks is read then, not when asked: the player may have moved the map
     * while the layers loaded. A modal map opened meanwhile (a route stop)
     * stays, and so does another view
     * @param place - The shop to select, if any, and where to look: read once the layers are in
     */
    function showInPage(place: () => InPagePlace): void {
        pendingLayers = deps.loadLayers().then((latest) => {
            if (!latest || !deps.inView()) { return; }
            const { target, at } = place();
            show(target ? () => resultsForTarget(deps, target) : () => allResults(deps), true, at);
        });
    }

    /**
     * Show the map, if the page has it
     * @param build - What it shows, and the world to show first
     * @param inPage - In the page (the Map view), not as a modal
     * @param at - Where the map looked before, to look there again
     */
    function show(build: () => { content: MapContent; worldId: string }, inPage = false, at: LookAgain = {}): void {
        const elements = findMapElements();
        if (!elements) { return; }
        const { content, worldId } = build();
        showResultsWorld(elements, content, at.look?.worldId ?? worldId, inPage, at);
    }

    return {
        showResultsView: ({ shop, target, keep }) => {
            const resolved = target ?? (shop ? { kind: 'shop' as const, shop } : undefined);
            showInPage(() => placeAgain(keep ? readView(state) : undefined, resolved));
        },
        restoreResultsView: (entry) => {
            // A shop picked in another world: the map shows its world, on it
            if (!restoreEntry(state, entry)) {
                const position = readMapViewEntry(entry).shop;
                if (position) { show(() => ({ content: resultsAround(deps, position), worldId: getWorldId(position.world) }), true); }
            }
        },
        getMap: () => state.session?.map
    };
}

/**
 * Where the Map view's map looks when shown again
 * @param kept - Where it looks now (or looked when it last showed) and its shop selected; undefined to fit it to the results
 * @param target - A target to focus (shop, bookmark, or placed items), if any
 * @returns As it was left, or focused on the target in its world
 */
function placeAgain(kept: MapViewEntry | undefined, target: MapFocusTarget | undefined): InPagePlace {
    const look = kept?.look;
    if (!target) { return { target: kept?.shop ? { kind: 'shop', shop: kept.shop } : undefined, at: { look } }; }
    if (target.kind === 'shop') {
        return { target, at: { look: look && getWorldId(target.shop.world) !== look.worldId ? undefined : look, reveal: true } };
    }
    return { target, at: {} };
}

/**
 * Open the dialog (if it is not open that way yet) with a new map session:
 * a new map, its tiles fetched again (the Map view's map that shows the same
 * world changes in place instead: {@link showInSession})
 * @param context - The dialog's state and dependencies, its elements, what the map shows, and whether in the page (the Map view), not as a modal
 */
function openSession(context: SessionContext): void {
    const { state, deps, elements, inPage, doubleMap } = context;
    const { dialog } = elements;
    // A map that is still open (or still loading) ends before the new one starts
    doubleMap.dispose(elements);
    state.sessionController?.abort();
    // The Map view's map gives way to a modal one (a route stop from the cart), and the other way round
    if (dialog.open && dialog.matches(':modal') === inPage) { dialog.close(); }
    const controller = new AbortController();
    state.sessionController = controller;
    const { signal } = controller;

    setupCloseButton(dialog, deps.closeModal);
    dialog.addEventListener('close', () => {
        // The close of a map that gave way to this one comes later, when this one is already open
        if (dialog.open) { return; }
        readLook(state);
        doubleMap.dispose(elements);
        controller.abort();
        if (deps.isOpenedFromCart()) {
            deps.clearOpenedFromCart();
            deps.onCloseFromCart();
        }
    }, { signal });
    if (!dialog.open) { showInPage(dialog); }

    void Promise.all([loadPlayerFeed(deps.getConfig().squaremap.playerRefreshMs), loadLeaflet()]).then(([feed]) => requestAnimationFrame(() => {
        // Closed (or opened elsewhere) before Leaflet was ready
        if (signal.aborted) { return; }
        startSession(context, { signal, feed });
    }));
}

/**
 * Make a player the selection instead of the shop: hide the shop circle,
 * show the player (and a button for their shops' trades) and fly there
 * @param context - The dialog's state and dependencies, and its elements
 * @param context.state - The dialog's state
 * @param context.deps - Its dependencies
 * @param context.elements - Map dialog elements
 * @param name - Clicked player
 */
function selectPlayer(context: { readonly state: MapDialogState; readonly deps: ShopMapDialogDependencies; readonly elements: MapElements }, name: string): void {
    const { state, deps, elements } = context;
    state.selected = undefined; state.bookmark = undefined; state.player = name;
    clearBookmarkHighlight(elements.dialog);
    state.session?.markers.deselect();
    if (elements.shopInfo) { renderPlayerInfo(elements.shopInfo, name, deps.getOwnerSummary(name), deps.showShopTrades); }
    state.session?.players.select(name);
}

/**
 * The Map view's map, when it shows a world now: what it shows changes in place
 * @param state - The dialog's state
 * @param worldId - The world to show
 * @returns Its session, if it shows that world in the page
 */
function liveSession(state: MapDialogState, worldId: string): MapSession | undefined {
    const { session, shown, sessionController } = state;
    const live = shown?.inPage === true && shown.content.worldId === worldId && sessionController?.signal.aborted === false;
    return live && shown.elements.dialog.open && !shown.elements.dialog.matches(':modal') ? session : undefined;
}

/**
 * Show other content on the Map view's map in place: its tiles stay, and
 * where it looks unless told to look elsewhere (fitted to other results,
 * or where a history entry looked); a player selected stays so while the
 * players show
 * @param context - The dialog's state and dependencies, and its elements
 * @param context.state - The dialog's state
 * @param context.deps - Its dependencies
 * @param context.elements - Map dialog elements
 * @param session - The map's session
 * @param content - What it shows now, on the session's centre tile
 * @param look - Where it looks; undefined to fit it to the results (or the shop selected)
 */
function showInSession(context: { readonly state: MapDialogState; readonly deps: ShopMapDialogDependencies; readonly elements: MapElements }, session: MapSession, content: SessionContent, look: MapLook | undefined): void {
    const { state, deps, elements } = context;
    state.selected = content.selected;
    session.show(content);
    if (!look || !looksAt(state, look)) { content.setView(session.map); }
    // The player selected stays so while the players show (still moving, the map not flown to them again)
    const { player } = state;
    if (player !== undefined && content.players && !content.selected && elements.shopInfo) {
        renderPlayerInfo(elements.shopInfo, player, deps.getOwnerSummary(player), deps.showShopTrades);
    } else {
        state.player = undefined;
    }
}

/** How long the map must be still before where it looks is kept in its history entry */
const LOOK_KEEP_DELAY_MS = 300;

/**
 * Keep where the Map view's map looks (and the shop selected) in its history entry, now and once it is still after a move
 * @param state - The dialog's state
 * @param note - Keep them in the entry
 * @returns Keep them now (before a step makes a new entry)
 */
function keepLookInEntry(state: MapDialogState, note: (shown: MapViewEntry) => void): () => void {
    const map = state.session?.map;
    const keep = (): void => {
        clearTimeout(timer);
        // This map's entry only: not after it closed and another view's entry is on top
        const shown = state.session?.map === map ? readView(state) : undefined;
        if (shown?.look) { note(shown); }
    };
    // Once the map is still: not at every step of a wheel zoom or a drag
    let timer: ReturnType<typeof setTimeout> | undefined;
    map?.on('movestart unload', () => { clearTimeout(timer); });
    map?.on('moveend', () => {
        clearTimeout(timer);
        timer = setTimeout(keep, LOOK_KEEP_DELAY_MS);
    });
    keep();
    return keep;
}

/** A map session's dialog: its state and dependencies, elements, content, and whether it is the Map view's */
interface SessionContext {
    readonly state: MapDialogState;
    readonly deps: ShopMapDialogDependencies;
    readonly elements: MapElements;
    readonly content: SessionContent;
    readonly inPage: boolean;
    readonly doubleMap: DoubleMapController;
    readonly onStarted: (feed: PlayerFeed, session: MapSession) => void;
}

/**
 * Start a map session once Leaflet is in: on the Map view a picked shop (a
 * "+N" dot too) and the shop put away (a click on the ground) are steps Back
 * undoes, and where the map looks is kept in its history entry
 * @param context - The dialog and what the map shows
 * @param run - Ends the session when aborted; the player feed
 * @param run.signal - Ends the session when aborted
 * @param run.feed - The player feed
 */
function startSession(context: SessionContext, run: Pick<Parameters<typeof startMapSession>[2], 'signal' | 'feed'>): void {
    const { state, deps, elements, content, inPage, doubleMap, onStarted } = context;
    state.selected = content.selected;
    state.player = undefined;
    // Keeps where the map looks in its entry now, before a step makes the next one
    let keepNow: (() => void) | undefined;
    const step = (entry: MapStep): void => {
        keepNow?.();
        deps.step(entry);
    };
    const session = startMapSession(elements, content, {
        ...run,
        // Made before the map pans or flies in on the shops behind the dot; zooming and moving are no steps
        onSelectShop: (shop, { pan }) => {
            if (shop.draw) {
                // A placed thing's "+N" only flies in (a step Back undoes): which one to open is picked once they stand apart
                if (!pan) {
                    if (inPage) { step({ shop: state.selected && placeOf(state.selected) }); }
                    return;
                }
                if (openPlaced(shop, inPage, deps)) { return; }
            }
            if (inPage) { step({ shop: placeOf(shop) }); }
            doubleMap.deselect();
            // What the map shows now: it changes in place (the layers, a refresh)
            selectShop(state, shop, state.shown?.content ?? content, pan);
        },
        onGroundClick: () => {
            const { shown } = state;
            if (!shown || (state.selected === undefined && state.player === undefined && state.bookmark === undefined)) { return; }
            doubleMap.deselect();
            if (inPage) { step({}); }
            deselect(state, shown);
        },
        onPlayerClick: (name) => {
            doubleMap.deselect();
            selectPlayer({ state, deps, elements }, name);
        },
        onBookmarkClick: bookmark => selectMapBookmark({ state, elements, doubleMap, onEdit: deps.onEditBookmark, onDisable: deps.onDisableBookmark }, bookmark),
        onAddBookmark: deps.onAddBookmark,
        restoreCoords: () => { restoreRestingCoords(state, elements); },
        onFullscreenChange: () => { doubleMap.invalidate(); },
        onEnd: (map) => {
            doubleMap.dispose(elements);
            if (state.session?.map === map) { state.session = undefined; }
        },
    });
    state.session = session;
    onStarted(run.feed, session);
    if (inPage) { keepNow = keepLookInEntry(state, deps.note); }
}

/**
 * Pressed on the map, something placed shows where it belongs: on the Map
 * view in its gallery, in front of the player; on a modal map (opened from
 * the item itself) the map closes, back to the item
 * @param shop - The placed thing
 * @param inPage - The Map view's map, not a modal
 * @param deps - Closes the modal map
 * @returns Whether it went there (else it is selected, as a shop is)
 */
function openPlaced(shop: ResultShop, inPage: boolean, deps: Pick<ShopMapDialogDependencies, 'closeModal'>): boolean {
    if (!inPage) {
        deps.closeModal();
        return true;
    }
    shop.open?.();
    return shop.open !== undefined;
}

/**
 * Forward dialog callbacks to {@link syncDoublePane}
 * @param dialog - Dialog state, dependencies, double-map controller and player feed
 * @param dialog.state - Dialog state
 * @param dialog.deps - Dialog dependencies
 * @param dialog.doubleMap - Secondary pane controller
 * @param dialog.feed - Shared player feed
 * @param target - Current primary elements, content, session and centre tile
 * @param target.elements - Map dialog elements
 * @param target.content - What the map shows
 * @param target.inPage - Whether the map is in-page
 * @param target.session - Primary map session
 * @param target.center - Primary centre tile
 */
function syncDoubleForDialog(
    dialog: { readonly state: MapDialogState; readonly deps: ShopMapDialogDependencies; readonly doubleMap: DoubleMapController; readonly feed: PlayerFeed | undefined },
    target: { readonly elements: MapElements; readonly content: MapContent; readonly inPage: boolean; readonly session: MapSession; readonly center: CenterTile },
): void {
    const { state, deps, doubleMap, feed } = dialog;
    const { elements, content, inPage, session, center } = target;
    syncDoublePane({
        state, doubleMap, feed,
        worldMaxSpan: deps.getConfig().squaremap.worldMaxSpan,
        getOwnerSummary: deps.getOwnerSummary,
        showShopTrades: deps.showShopTrades,
        step: deps.step,
        showShop: (shop) => { showResultShop(elements, deps, content.view, shop); },
        openPlaced: (shop) => openPlaced(shop, inPage, deps),
        onBookmarkClick: bookmark => selectMapBookmark({ state, elements, doubleMap, onEdit: deps.onEditBookmark, onDisable: deps.onDisableBookmark }, bookmark),
        onAddBookmark: deps.onAddBookmark,
    }, { elements, inPage, session, center, view: content.view, shops: content.shops });
}
