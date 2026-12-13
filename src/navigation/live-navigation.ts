/**
 * Live navigation orchestrator — start/stop and the navigation dialog's
 * controls.
 *
 * Coordinates between nav-map (Leaflet infrastructure), nav-updates (route
 * recalculation, animation, distance display), nav-controls (follow and view
 * world modes), nav-player-poll (player tracking via the shared player feed)
 * and navigate-tab.
 *
 * @module navigation/live-navigation
 */

import { DIALOG_IDS, SELECTORS, WORLDS } from '../constants.js';
import { debugNavigation } from '../debug.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { loadLeaflet } from '../map/leaflet.js';
import type { PlayerFeed } from '../map/player-feed.js';
import { loadPlayerFeed } from '../map/player-feed-loader.js';
import { getWorldId } from '../map/worlds.js';
import type { RouteStop } from '../types.js';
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
        progress: { completedKeys: Set<string>; currentIndex: number };
        start: (playerName: string) => void;
        stop: () => void;
        markStopComplete: (key: string) => void;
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
}

/** Public API returned by the factory */
export interface LiveNavigationHandler {
    startNavigation: () => Promise<void>;
    stopNavigation: () => void;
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
 * @param deps - Stores and handlers
 * @param playerPoll - The player tracking
 * @param feed - The shared player feed
 */
function initMapAndStartTracking(deps: LiveNavigationDeps, playerPoll: NavPlayerPoll, feed: PlayerFeed): void {
    const { navigationStore } = deps;
    // Every stop, so completed ones stay on the map (and in the progress when one is clicked)
    const route = deps.computeRoute(navigationStore.playerPosition, false);
    debugNavigation('Initializing map stops=%d viewWorld=%s playerWorld=%s worlds=%o', route.length, navigationStore.viewWorld,
        navigationStore.playerPosition?.world, [...new Set(route.map(stop => getWorldId(stop.world)))]);
    deps.navMapHandler.initNavigationMapDialog(route);

    if (navigationStore.mode === 'follow' && navigationStore.playerPosition) {
        deps.navUpdatesHandler.centerMapOnPlayer();
    }

    playerPoll.startTracking(feed);
    deps.navUpdatesHandler.startNavAnimationLoop();
}

/**
 * Wire the navigation dialog's controls (the cart's Start button is wired in app/navigation-setup.ts)
 * @param controls - Follow and view world controls
 * @param stopNavigation - Ends navigation
 * @param isActive - Whether navigation is on
 */
function wireNavigationControls(controls: NavControls, stopNavigation: () => void, isActive: () => boolean): void {
    document.querySelector(SELECTORS.RECENTER_MAP)?.addEventListener('click', controls.switchToFollowMode);
    document.querySelector('#close-nav')?.addEventListener('click', stopNavigation);
    document.querySelector('#nav-follow-toggle')?.addEventListener('click', controls.toggleFollowMode);
    document.querySelector(SELECTORS.NAV_VIEW_MODE_TOGGLE)?.addEventListener('click', controls.toggleViewWorldMode);
    document.querySelector(SELECTORS.NAV_WORLD_TOGGLE)?.addEventListener('click', controls.toggleViewWorld);

    const navDialog = document.querySelector<HTMLDialogElement>(SELECTORS.NAV_DIALOG);
    navDialog?.addEventListener('click', (event) => {
        if (event.target === navDialog) {
            stopNavigation();
        }
    });
    // Escape closes the dialog on its own: end navigation too, so nothing keeps tracking
    navDialog?.addEventListener('close', () => {
        if (isActive()) { stopNavigation(); }
    });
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
        openDialog(DIALOG_IDS.NAV);

        const [feed] = await Promise.all([
            loadPlayerFeed(deps.getConfig().squaremap.playerRefreshMs),
            playerPoll.fetchInitialPlayerPosition(playerName.toLowerCase()),
            loadLeaflet(),
        ]);
        requestAnimationFrame(() => {
            // Navigation may have stopped while the position and Leaflet loaded
            if (navigationStore.isActive) { initMapAndStartTracking(deps, playerPoll, feed); }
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

        document.querySelector<HTMLDialogElement>(SELECTORS.NAV_DIALOG)?.close();

        openDialog(DIALOG_IDS.CART, () => {
            deps.renderCartDialog();
            deps.switchTab('navigate');
        });
    }

    return {
        startNavigation,
        stopNavigation,
        toggleNavigation() {
            if (navigationStore.isActive) {
                stopNavigation();
            } else {
                void startNavigation();
            }
        },
        setupNavigationControls: () => { wireNavigationControls(controls, stopNavigation, () => navigationStore.isActive); },
        switchToManualMode: controls.switchToManualMode,
        initViewWorldButtons: controls.renderViewWorldButtons,
        renderNavigateTab: createNavigateTabRenderer(state, deps),
    };
}
