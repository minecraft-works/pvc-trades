/**
 * Shop Map Dialog Module
 *
 * The results map (ADR-043): the shops of the current results, coloured by
 * their best deal, with the Nearby circle, one world at a time, players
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

import { DIALOG_IDS } from '../constants/selectors.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import type { ShopFilter } from '../search/shop-filter.js';
import type { ShopSummary } from '../search/shop-summary.js';
import { getTileCoords } from '../tile-coords.js';
import { loadLeaflet } from './leaflet.js';
import { loadPlayerFeed } from './player-feed-loader.js';
import { countShopsPerWorld, pickStartWorld, type ResultShop, type ShopPosition, toShopWithoutResults } from './result-shops.js';
import { describeResults, describeResultsTitle, describeShopTitle, fitResults, focusResultShop, getResultsCenter, type ResultsMapView, viewOfShop } from './results-map.js';
import { renderPlayerInfo, renderResultShopInfo } from './shop-map-info.js';
import { findMapElements, type MapElements, type MapSession, type SessionContent, startMapSession } from './shop-map-session-view.js';
import { TILE_CONFIG } from './tile-loader.js';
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
    /** Leave the Map view (its ✕): back to the view before */
    leaveView: () => void;
}

/** Handler returned by factory */
export interface ShopMapDialogHandler {
    /** Open the map on the shop at these coordinates alone, selected (a route stop, a flip); `title` names a place that isn't a shop (map art) */
    openShop: (x: number, y: number, z: number, world: string, title?: string) => void;
    /** Show the map of the current results in the page, not as a modal: the Map view (ADR-058); with a shop (a row's), on it, selected */
    showResultsView: (shop?: ShopPosition) => void;
    /** Get the current Leaflet map instance (for testing) */
    getMap: () => L.Map | undefined;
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
    /** One shop alone: the players stack over its dot, so one standing at it is pressed, not the shop (the results map keeps its shops on top) */
    readonly playersOverShops?: boolean;
}

/**
 * Make the close button close the map (once per page): a modal closes; the Map view goes back to the view before
 * @param dialog - Map dialog
 * @param leaveView - Leave the Map view
 */
function setupCloseButton(dialog: HTMLDialogElement, leaveView: () => void): void {
    const closeButton = dialog.querySelector<HTMLElement>('#close-map');
    if (closeButton && !Object.hasOwn(closeButton.dataset, 'initialized')) {
        closeButton.dataset['initialized'] = 'true';
        closeButton.addEventListener('click', () => {
            if (dialog.matches(':modal')) { dialog.close(); } else { leaveView(); }
        });
    }
}

/**
 * Show the world toggle, offering the world after this one
 * @param toggle - The toggle button (wired once per page to `onClick`)
 * @param content - What the map shows
 * @param worldId - World shown
 * @param onClick - Called when the toggle is clicked
 * @returns The world the toggle offers, unless it offers none
 */
function offerNextWorld(toggle: HTMLButtonElement | null, content: MapContent, worldId: string, onClick: () => void): string | undefined {
    const worlds = countShopsPerWorld(content.shops);
    const next = worlds[(worlds.findIndex(entry => entry.world === worldId) + 1) % worlds.length];
    const nextWorld = next && next.world !== worldId ? next.world : undefined;
    if (!toggle) { return nextWorld; }
    if (!Object.hasOwn(toggle.dataset, 'initialized')) {
        toggle.dataset['initialized'] = 'true';
        toggle.addEventListener('click', onClick);
    }
    toggle.classList.toggle('hidden', !nextWorld);
    toggle.dataset['world'] = worldId;
    toggle.textContent = next ? `${getWorldDisplayName(next.world)} (${String(next.count)}) ›` : '';
    toggle.title = next ? `Show the results in the ${getWorldDisplayName(next.world)}` : '';
    return nextWorld;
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
    if (elements.shopInfo) {
        const summary = deps.getShopSummary(shop.x, shop.y, shop.z, shop.world);
        renderResultShopInfo(elements.shopInfo, shop, summary, { onShowTrades: deps.showShopTrades, getDeviation: view.getDeviation });
    }
}

/**
 * What one world of the map shows: on the focused shop (selected) in its
 * world, else fitted to the world's shops. Shows the selected shop's
 * details, or a summary of the world's results.
 * @param elements - Map dialog elements
 * @param deps - The dialog's dependencies
 * @param content - What the map shows
 * @param worldId - World to show
 * @returns The session's content
 */
function showWorld(elements: MapElements, deps: ShopMapDialogDependencies, content: MapContent, worldId: string): SessionContent {
    const { view, focus } = content;
    if (elements.title) { elements.title.textContent = content.title; }
    const selected = focus && getWorldId(focus.world) === worldId ? focus : undefined;
    const center = selected ? getTileCoords(selected.x, selected.z, TILE_CONFIG.tileSize) : getResultsCenter(view, worldId);
    if (selected) {
        showResultShop(elements, deps, view, selected);
    } else {
        elements.coords.textContent = describeResults(view, worldId);
        elements.shopInfo?.classList.add('hidden');
    }
    return {
        worldId,
        selected,
        shops: content.shops,
        playersOverShops: content.playersOverShops === true,
        center: { tileX: center.tileX, tileZ: center.tileZ },
        showShop: (shop) => { showResultShop(elements, deps, view, shop); },
        setView: (map) => {
            if (selected) { focusResultShop(map, view, selected, center); } else { fitResults(map, view, worldId, center); }
        },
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
    // A shop past the cap, or not among the results, still gets its dot and its world
    const shops = view.shops.includes(focus) ? view.shops : [...view.shops, focus];
    return { view, focus, shops, title: describeResultsTitle(view) };
}

/**
 * The map of one shop alone (a route stop, a flip), or of a titled place that is no shop (where map art hangs)
 * @param deps - The dialog's dependencies
 * @param position - Its location
 * @param title - The place's name, for a place that is no shop
 * @returns Only that shop
 */
function shopAlone(deps: ShopMapDialogDependencies, position: ShopPosition, title: string | undefined): MapContent {
    // A titled place's dot carries the title
    const focus = title === undefined ? shopAt(deps, position) : toShopWithoutResults({ ...position, shopName: title, shopOwner: undefined });
    // Only this shop: the current search has nothing to do with a route stop or a flip
    const view = viewOfShop(focus);
    return { view, focus, shops: view.shops, title: describeShopTitle(focus), playersOverShops: true };
}

/**
 * Create shop map dialog handler
 * @param deps - External dependencies injected from main.ts
 * @returns Handler with open/close functions for the shop map dialog
 */
export function createShopMapDialogHandler(deps: ShopMapDialogDependencies): ShopMapDialogHandler {
    /** The open map, set once Leaflet has loaded */
    let session: MapSession | undefined;
    /** Aborted when the open map closes: ends the session and its listeners */
    let sessionController: AbortController | undefined;
    /** What the results map's world toggle does now, if it shows */
    let showNextWorld: (() => void) | undefined;

    /**
     * Make a shop dot the selected shop: move the pin there and show its details.
     * Any selected player is deselected.
     * @param shop - Clicked shop
     * @param content - What the map shows: it shows the shop's details
     */
    function selectShop(shop: ResultShop, content: SessionContent): void {
        session?.players.select(undefined);
        content.showShop(shop);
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
        if (elements.shopInfo) { renderPlayerInfo(elements.shopInfo, name, deps.getOwnerSummary(name), deps.showShopTrades); }
        session?.players.select(name);
    }

    /**
     * Open the dialog (if it is not open that way yet) with a new map session
     * @param elements - Map dialog elements
     * @param content - What the map shows
     * @param inPage - Open in the page (the Map view), not as a modal
     */
    function openSession(elements: MapElements, content: SessionContent, inPage: boolean): void {
        const { dialog } = elements;
        // A map that is still open (or still loading) ends before the new one starts
        sessionController?.abort();
        // The Map view's map gives way to a modal one (a route stop from the cart), and the other way round
        if (dialog.open && dialog.matches(':modal') === inPage) { dialog.close(); }
        const controller = new AbortController();
        sessionController = controller;
        const { signal } = controller;

        setupCloseButton(dialog, deps.leaveView);
        dialog.addEventListener('close', () => {
            // The close of a map that gave way to this one comes later, when this one is already open
            if (dialog.open) { return; }
            controller.abort();
            if (deps.isOpenedFromCart()) {
                deps.clearOpenedFromCart();
                deps.onCloseFromCart();
            }
        }, { signal });
        if (!dialog.open) {
            if (inPage) {
                // Shown in the page, the map leaves the focus where it was: a tab, or the search being typed in
                const focused = document.activeElement;
                dialog.show();
                if (focused instanceof HTMLElement) { focused.focus({ preventScroll: true }); }
            } else {
                openDialog(DIALOG_IDS.MAP);
            }
        }

        void Promise.all([loadPlayerFeed(deps.getConfig().squaremap.playerRefreshMs), loadLeaflet()]).then(([feed]) => requestAnimationFrame(() => {
            // Closed (or opened elsewhere) before Leaflet was ready
            if (signal.aborted) { return; }
            session = startMapSession(elements, content, {
                signal, feed,
                onSelectShop: (shop) => { selectShop(shop, content); },
                onPlayerClick: (name) => { selectPlayer(elements, name); },
                onEnd: (map) => { if (session?.map === map) { session = undefined; } },
            });
        }));
    }

    /**
     * Show one world of the map; the world toggle offers the next world
     * @param elements - Map dialog elements
     * @param content - What the map shows
     * @param worldId - World to show
     * @param inPage - In the page (the Map view), not as a modal
     */
    function showResultsWorld(elements: MapElements, content: MapContent, worldId: string, inPage: boolean): void {
        const next = offerNextWorld(elements.worldToggle, content, worldId, () => { showNextWorld?.(); });
        showNextWorld = next === undefined ? undefined : () => { showResultsWorld(elements, content, next, inPage); };
        openSession(elements, showWorld(elements, deps, content, worldId), inPage);
    }

    /**
     * Show the map, if the page has it
     * @param build - What it shows, and the world to show first
     * @param inPage - In the page (the Map view), not as a modal
     */
    function show(build: () => { content: MapContent; worldId: string }, inPage = false): void {
        const elements = findMapElements();
        if (!elements) { return; }
        const { content, worldId } = build();
        showResultsWorld(elements, content, worldId, inPage);
    }

    /**
     * The map of the current results, on the world with the most of them (or the Nearby filter's)
     * @returns What it shows, and the world to show first
     */
    function allResults(): { content: MapContent; worldId: string } {
        const view = deps.getResultsView();
        const content = { view, focus: undefined, shops: view.shops, title: describeResultsTitle(view) };
        return { content, worldId: pickStartWorld(countShopsPerWorld(view.shops), view.nearby?.origin.world) };
    }

    return {
        openShop: (x, y, z, world, title) => { show(() => ({ content: shopAlone(deps, { x, y, z, world }, title), worldId: getWorldId(world) })); },
        showResultsView: (shop) => {
            show(shop ? () => ({ content: resultsAround(deps, shop), worldId: getWorldId(shop.world) }) : allResults, true);
        },
        getMap: () => session?.map
    };
}
