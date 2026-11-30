/**
 * Polling the navigating player's position: the first position before the
 * map opens, then a poll every `playerRefreshMs` (paused while the page is
 * hidden) that moves the marker, updates the distance, completes stops on
 * arrival and follows the player through portals.
 *
 * @module navigation/nav-player-poll
 */

import { SELECTORS } from '../constants.js';
import { debugInterpolation, debugNavigation, debugPlayerPoll } from '../debug.js';
import { fetchPlayers, getPlayerWorld, PLAYER_FETCH_TIMEOUT_MS } from '../map/players.js';
import { createVisibilityPoller } from '../polling/visibility-poller.js';
import { hasPositionMoved } from '../routing/navigation-helpers.js';
import type { Player, RouteStop } from '../types.js';
import type { NavState } from './nav-state.js';

/** The player moved this far (blocks) since the last poll: optimise the route again */
const REROUTE_DISTANCE = 10;

/** A player's position as the navigation store keeps it */
interface NavPlayerPosition { x: number; y: number; z: number; world: string; yaw?: number | undefined }

/** Dependencies of {@link createNavPlayerPoll} */
export interface NavPlayerPollDeps {
    navigationStore: {
        isActive: boolean;
        playerPosition: NavPlayerPosition | undefined;
        viewWorldMode: 'auto' | 'manual';
        setPlayerPosition: (pos: NavPlayerPosition) => void;
        setViewWorld: (world: string) => void;
    };
    navMapHandler: { initNavigationMapDialog: (route: RouteStop[]) => void };
    navUpdatesHandler: {
        updatePlayerMarker: () => void;
        updateLiveDistance: () => void;
        checkAutoAdvance: () => void;
        recalculateRouteFromPlayer: () => void;
        updatePlayerToNextLine: () => void;
    };
    getConfig: () => { squaremap: { playerRefreshMs: number } };
    playerPositionService: {
        pushSample: (name: string, sample: { x: number; y: number; z: number; yaw?: number | undefined; timestamp: number }) => void;
        resetPlayer: (name: string) => void;
        getPhase: (name: string) => string | undefined;
        getVelocity: (name: string) => { vx: number; vz: number } | undefined;
    };
    updateNearbyShopTooltip: () => void;
    /** Show the view mode and world on their buttons */
    renderViewWorldButtons: () => void;
}

/** Public API */
export interface NavPlayerPoll {
    /** Fetch where the player is before the map opens */
    fetchInitialPlayerPosition: (playerName: string) => Promise<void>;
    /** Poll now and then every `playerRefreshMs` */
    startPolling: () => void;
    /** Stop polling; a poll in flight is aborted */
    stopPolling: () => void;
}

/**
 * The player name field and the name typed into it, lowercased
 * @returns The field (if on the page) and the name (empty when none)
 */
function getPlayerNameInput(): { input: HTMLInputElement | null; name: string } {
    const input = document.querySelector<HTMLInputElement>(SELECTORS.PLAYER_NAME_INPUT);
    return { input, name: input?.value.trim().toLowerCase() ?? '' };
}

/**
 * Show "player not found" message in distance display
 * @param playerNameInput - The player name input element, or null if not found
 */
function showPlayerNotFound(playerNameInput: HTMLInputElement | null): void {
    const distanceDisplay = document.querySelector('#nav-dialog-distance');
    if (distanceDisplay) {
        const label = document.createElement('span');
        label.className = 'distance-label';
        label.textContent = `Player "${playerNameInput?.value ?? ''}" not found`;
        distanceDisplay.replaceChildren(label);
    }
}

/**
 * Where a player from the feed is, as the navigation store keeps it
 * @param player - Player from the feed
 * @returns Position with normalised world
 */
function toNavPosition(player: Player): NavPlayerPosition {
    return { x: player.position.x, y: player.position.y, z: player.position.z, world: getPlayerWorld(player), yaw: player.rotation?.yaw };
}

/**
 * Create the player polling of live navigation.
 * @param state - Shared navigation state (holds the poller)
 * @param deps - Stores, handlers and settings
 * @returns Polling controls
 */
export function createNavPlayerPoll(state: NavState, deps: NavPlayerPollDeps): NavPlayerPoll {
    const { navigationStore, playerPositionService } = deps;

    function setPosition(position: NavPlayerPosition): void {
        navigationStore.setPlayerPosition(position);
        // For E2E tests: the dev server and `--mode e2e` builds show the last applied position
        if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
            globalThis.__currentPlayerPosition = position;
        }
    }

    function pushSample(player: Player): void {
        playerPositionService.pushSample(player.name, {
            x: player.position.x,
            y: player.position.y,
            z: player.position.z,
            yaw: player.rotation?.yaw,
            timestamp: performance.now(),
        });
        const phase = playerPositionService.getPhase(player.name) ?? 'idle';
        const velocity = playerPositionService.getVelocity(player.name);
        debugInterpolation('sample pushed player=%s phase=%s vx=%.4f vz=%.4f',
            player.name, phase, velocity ? velocity.vx : 0, velocity ? velocity.vz : 0);
    }

    /**
     * The player went through a portal: show their new world
     * @param player - Player from the feed
     * @param playerWorld - World they are in now
     * @param previousWorld - World they were in
     * @returns True when the map was rebuilt for the new world
     */
    function handlePortalCrossing(player: Player, playerWorld: string, previousWorld: string): boolean {
        debugNavigation('Player crossed portal from %s to %s, auto-switching view', previousWorld, playerWorld);
        navigationStore.setViewWorld(playerWorld);
        playerPositionService.resetPlayer(player.name);
        pushSample(player);
        deps.renderViewWorldButtons();

        if (state.map && state.mapWorld !== playerWorld) {
            deps.navMapHandler.initNavigationMapDialog(state.currentWorldRoute);
            return true;
        }
        return false;
    }

    function handleFoundPlayer(player: Player, previousPosition: NavPlayerPosition | undefined): void {
        const position = toNavPosition(player);
        setPosition(position);

        const previousWorld = previousPosition?.world;
        const crossedPortal = previousWorld !== undefined && previousWorld !== position.world;
        if (navigationStore.viewWorldMode === 'auto' && crossedPortal && handlePortalCrossing(player, position.world, previousWorld)) {
            return;
        }

        pushSample(player);
        const updates = deps.navUpdatesHandler;
        updates.updatePlayerMarker();
        updates.updateLiveDistance();
        updates.checkAutoAdvance();
        deps.updateNearbyShopTooltip();

        const currentPos = navigationStore.playerPosition;
        if (!currentPos) { return; }
        if (hasPositionMoved(previousPosition, currentPos, REROUTE_DISTANCE)) {
            updates.recalculateRouteFromPlayer();
        }
        updates.updatePlayerToNextLine();
        // Map centering in follow mode is handled by the animation loop (60fps via
        // spring-damper interpolation), so no per-poll centerMapOnPlayer call needed.
    }

    async function pollPlayerPosition(signal: AbortSignal): Promise<void> {
        const { input, name } = getPlayerNameInput();
        if (!name || !state.map) { return; }

        try {
            const players = await fetchPlayers(signal);
            // Navigation may have stopped while the request was in flight
            if (signal.aborted || !navigationStore.isActive) { return; }
            const player = players.find(candidate => candidate.name.toLowerCase() === name);
            if (!player) {
                debugPlayerPoll('Player not found: %s', name);
                showPlayerNotFound(input);
                return;
            }
            const previousPosition = navigationStore.playerPosition;
            debugPlayerPoll('Player found name=%s world=%s x=%d z=%d prevWorld=%s',
                player.name, player.world, player.position.x, player.position.z, previousPosition?.world);
            handleFoundPlayer(player, previousPosition);
        } catch (error) {
            debugPlayerPoll('Poll failed: %s', error);
            console.warn('Failed to poll player position:', error);
        }
    }

    async function fetchInitialPlayerPosition(playerName: string): Promise<void> {
        try {
            const players = await fetchPlayers();
            const player = players.find(candidate => candidate.name.toLowerCase() === playerName);
            if (!player) { return; }

            const position = toNavPosition(player);
            setPosition(position);
            if (navigationStore.viewWorldMode === 'auto') {
                navigationStore.setViewWorld(position.world);
                deps.renderViewWorldButtons();
            }
            playerPositionService.pushSample(player.name, { x: position.x, y: position.y, z: position.z, yaw: position.yaw, timestamp: performance.now() });
            debugNavigation('Initial player position world=%s x=%d y=%d z=%d', position.world, position.x, position.y, position.z);
        } catch (error) {
            debugNavigation('Failed to get initial player position: %s', error);
            console.warn('Failed to get initial player position:', error);
        }
    }

    function stopPolling(): void {
        state.poller?.stop();
        state.poller = undefined;
    }

    function startPolling(): void {
        stopPolling();
        const poller = createVisibilityPoller({
            intervalMs: deps.getConfig().squaremap.playerRefreshMs,
            timeoutMs: PLAYER_FETCH_TIMEOUT_MS,
            run: pollPlayerPosition,
        });
        state.poller = poller;
        void poller.pollNow();
        poller.start();
    }

    return { fetchInitialPlayerPosition, startPolling, stopPolling };
}
