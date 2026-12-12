/**
 * Tracking the navigating player's position: the first position (one poll)
 * before the map opens, then every update of the shared player feed
 * (ADR-027) moves the marker, updates the distance, completes stops on
 * arrival and follows the player through portals.
 *
 * @module navigation/nav-player-poll
 */

import { SELECTORS } from '../constants.js';
import { debugInterpolation, debugNavigation, debugPlayerPoll } from '../debug.js';
import type { PlayerFeed } from '../map/player-feed.js';
import { withReportedPositions } from '../map/player-presence.js';
import type { Player } from '../map/player-schema.js';
import { fetchPlayers, getPlayerWorld } from '../map/players.js';
import { hasPositionMoved } from '../routing/navigation-helpers.js';
import type { RouteStop } from '../types.js';
import type { NavState } from './nav-state.js';

/** The player moved this far (blocks, on x or z) since the route was last planned: plan it again (ADR-050) */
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
    /** Follow the player's position in the feed */
    startTracking: (feed: PlayerFeed) => void;
    /** Stop following the feed */
    stopTracking: () => void;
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
 * Create the player tracking of live navigation.
 * @param state - Shared navigation state (holds the feed subscription)
 * @param deps - Stores and handlers
 * @returns Tracking controls
 */
export function createNavPlayerPoll(state: NavState, deps: NavPlayerPollDeps): NavPlayerPoll {
    const { navigationStore, playerPositionService } = deps;
    /** Where the route was last planned from: walking past REROUTE_DISTANCE plans it again, however slowly */
    let plannedFrom: NavPlayerPosition | undefined;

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
        if (plannedFrom?.world !== currentPos.world || hasPositionMoved(plannedFrom, currentPos, REROUTE_DISTANCE)) {
            plannedFrom = currentPos;
            updates.recalculateRouteFromPlayer();
        }
        updates.updatePlayerToNextLine();
        // Map centering in follow mode is handled by the animation loop (60fps via
        // spring-damper interpolation), so no per-poll centerMapOnPlayer call needed.
    }

    /**
     * Move the navigation along with the player's new position (the feed reports errors)
     * @param players - Players from the feed
     */
    function onPlayers(players: Player[]): void {
        const { input, name } = getPlayerNameInput();
        if (!name || !state.map || !navigationStore.isActive) { return; }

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
    }

    async function fetchInitialPlayerPosition(playerName: string): Promise<void> {
        try {
            // The game mod's position, when it reports, over the map server's
            const players = withReportedPositions(await fetchPlayers());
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

    function stopTracking(): void {
        state.stopPlayerFeed?.();
        state.stopPlayerFeed = undefined;
    }

    function startTracking(feed: PlayerFeed): void {
        stopTracking();
        state.stopPlayerFeed = feed.subscribe(onPlayers);
    }

    return { fetchInitialPlayerPosition, startTracking, stopTracking };
}
