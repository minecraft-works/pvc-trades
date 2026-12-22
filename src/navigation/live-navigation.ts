/**
 * Live navigation orchestrator — start/stop and the Route view's controls.
 * Navigation shows in the Route view (ADR-058), whose tab is there while
 * navigating: leaving the view keeps navigating, End route stops.
 *
 * Coordinates between nav-map (Leaflet infrastructure), nav-updates (route
 * recalculation, animation, distance display), nav-controls (follow and view
 * world modes), nav-player-poll (player tracking via the shared player feed)
 * and navigate-tab.
 *
 * @module navigation/live-navigation
 */

import { WORLDS } from '../constants/game.js';
import { DIALOG_IDS, SELECTORS } from '../constants/selectors.js';
import { debugNavigation } from '../debug.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { loadLeaflet } from '../map/leaflet.js';
import type { PlayerFeed } from '../map/player-feed.js';
import { loadPlayerFeed } from '../map/player-feed-loader.js';
import { getWorldId } from '../map/worlds.js';
import type { RouteStop } from '../routing/route-stop.js';
import { createNavControls, type NavControls, type NavControlsDeps } from './nav-controls.js';
import type { NavMapHandler } from './nav-map.js';
import { createNavPlayerPoll, type NavPlayerPoll, type NavPlayerPollDeps } from './nav-player-poll.js';
import { destroyNavMap, type NavState } from './nav-state.js';
import type { NavUpdatesHandler } from './nav-updates.js';
import { createNavigateTabRenderer, type NavigateTabDeps } from './navigate-tab.js';

// ============================================================================
// Dependencies and handler interface
// ============================================================================

/** Dependencies injected by main.ts */
export interface LiveNavigationDeps extends NavigateTabDeps, Omit<NavPlayerPollDeps, 'renderViewWorldButtons'> {
    navigationStore: NavControlsDeps['navigationStore'] & NavPlayerPollDeps['navigationStore'] & {
        playerName: string;
        start: (playerName: string) => void;
        stop: () => void;
    };
    navMapHandler: NavMapHandler;
    navUpdatesHandler: NavUpdatesHandler;
    getAllCartStops: () => RouteStop[];
    renderCartDialog: () => void;
    switchTab: (tab: 'cart' | 'navigate') => void;
    getElement: <T extends HTMLElement = HTMLElement>(id: string) => T;
    playerPositionService: NavPlayerPollDeps['playerPositionService'] & {
        removePlayer: (name: string) => void;
    };
    cartStoreUniqueCount: () => number;
    getConfig: () => { squaremap: { playerRefreshMs: number } };
    /** The Route view the navigation map shows in (ADR-058) */
    routeView: RouteView;
}

/** The Route view: its tab shows while navigating */
export interface RouteView {
    /** Turn the Route tab on and show the view */
    show: () => void;

    /** Navigation ended: the map closes and the tab goes */
    end: () => void;
}

/** Public API returned by the factory */
export interface LiveNavigationHandler {
    startNavigation: () => Promise<void>;
    stopNavigation: () => void;
    /** The Route view shows the navigation map: it gets its view and follows the player again */
    showMap: () => void;
    /** The Route view hides it: navigation goes on without moving the map */
    hideMap: () => void;
    toggleNavigation: () => void;
    setupNavigationControls: () => void;
    switchToManualMode: () => void;
    initViewWorldButtons: () => void;
    renderNavigateTab: () => void;
}

// ============================================================================
// Steps
// ============================================================================

/**
 * The name typed into the player name field; focuses the field when it is empty
 * @returns The trimmed name, or undefined when there is none
 */
function readPlayerName(): string | undefined {
    const playerNameInput = document.querySelector<HTMLInputElement>(SELECTORS.PLAYER_NAME_INPUT);
    const playerName = playerNameInput?.value.trim();
    if (!playerName) {
        playerNameInput?.focus();
        return undefined;
    }
    return playerName;
}

/**
 * Draw the route on a new map and follow the player in the feed
 * @param state - Shared navigation state
 * @param deps - Stores and handlers
 * @param playerPoll - The player tracking
 * @param feed - The shared player feed
 */
function initMapAndStartTracking(state: NavState, deps: LiveNavigationDeps, playerPoll: NavPlayerPoll, feed: PlayerFeed): void {
    const { navigationStore } = deps;
    // Every stop, so completed ones stay on the map (and in the progress when one is clicked)
    const route = deps.computeRoute(navigationStore.playerPosition, false);
    debugNavigation('Initializing map stops=%d viewWorld=%s playerWorld=%s worlds=%o', route.length, navigationStore.viewWorld,
        navigationStore.playerPosition?.world, [...new Set(route.map(stop => getWorldId(stop.world)))]);
    // Framed on the player (follow mode) or the route, once the Route view shows it
    deps.navMapHandler.initNavigationMapDialog(route);

    playerPoll.startTracking(feed);
    if (state.shown) { deps.navUpdatesHandler.startNavAnimationLoop(); }
}

/**
 * Wire the Route view's controls (the cart's Start button is wired in app/navigation-setup.ts)
 * @param controls - Follow and view world controls
 * @param stopNavigation - Ends navigation
 */
function wireNavigationControls(controls: NavControls, stopNavigation: () => void): void {
    document.querySelector(SELECTORS.RECENTER_MAP)?.addEventListener('click', controls.switchToFollowMode);
    document.querySelector('#stop-nav')?.addEventListener('click', stopNavigation);
    document.querySelector('#nav-follow-toggle')?.addEventListener('click', controls.toggleFollowMode);
    document.querySelector(SELECTORS.NAV_VIEW_MODE_TOGGLE)?.addEventListener('click', controls.toggleViewWorldMode);
    document.querySelector(SELECTORS.NAV_WORLD_TOGGLE)?.addEventListener('click', controls.toggleViewWorld);
}

// ============================================================================
// Factory
// ============================================================================

/**
 * Create the live navigation handler.
 *
 * @param state  Shared mutable NavState
 * @param deps   Callbacks and stores from main.ts
 * @returns Handler object with live navigation lifecycle functions
 */
export function createLiveNavigationHandler(state: NavState, deps: LiveNavigationDeps): LiveNavigationHandler {
    const { navigationStore } = deps;
    const controls = createNavControls(state, deps);
    const playerPoll = createNavPlayerPoll(state, { ...deps, renderViewWorldButtons: controls.renderViewWorldButtons });

    async function startNavigation(): Promise<void> {
        const playerName = readPlayerName();
        if (!playerName) { return; }

        debugNavigation('Starting navigation player=%s cartSize=%d', playerName, deps.cartStoreUniqueCount());
        navigationStore.start(playerName);
        controls.renderFollowMode();
        controls.renderViewWorldButtons();

        deps.getElement<HTMLDialogElement>(DIALOG_IDS.CART).close();
        if (!document.querySelector(SELECTORS.NAV_DIALOG)) {
            console.error('nav-dialog element not found!');
            return;
        }
        deps.routeView.show();

        const [feed] = await Promise.all([
            loadPlayerFeed(deps.getConfig().squaremap.playerRefreshMs),
            playerPoll.fetchInitialPlayerPosition(playerName.toLowerCase()),
            loadLeaflet(),
        ]);
        requestAnimationFrame(() => {
            // Navigation may have stopped while the position and Leaflet loaded
            if (navigationStore.isActive) { initMapAndStartTracking(state, deps, playerPoll, feed); }
        });
    }

    function stopNavigation(): void {
        deps.navUpdatesHandler.stopNavAnimationLoop();
        playerPoll.stopTracking();
        deps.playerPositionService.removePlayer(navigationStore.playerName);
        navigationStore.stop();

        destroyNavMap(state);
        state.currentRoute = [];
        state.mapWorld = WORLDS.OVERWORLD;
        state.shown = false;

        deps.routeView.end();

        openDialog(DIALOG_IDS.CART, () => {
            deps.renderCartDialog();
            deps.switchTab('navigate');
        });
    }

    return {
        startNavigation,
        stopNavigation,
        showMap() {
            state.shown = true;
            // Before Leaflet is in there is no map yet: it is framed when drawn
            deps.navMapHandler.frameNavMap();
            if (state.map) { deps.navUpdatesHandler.startNavAnimationLoop(); }
        },
        hideMap() {
            // Hidden, the map neither moves nor loads tiles; the position is still followed
            state.shown = false;
            deps.navUpdatesHandler.stopNavAnimationLoop();
        },
        toggleNavigation() {
            if (navigationStore.isActive) {
                stopNavigation();
            } else {
                void startNavigation();
            }
        },
        setupNavigationControls: () => { wireNavigationControls(controls, stopNavigation); },
        switchToManualMode: controls.switchToManualMode,
        initViewWorldButtons: controls.renderViewWorldButtons,
        renderNavigateTab: createNavigateTabRenderer(state, deps),
    };
}
