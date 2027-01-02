/**
 * Tracking the navigating player's position: the first position (one poll)
 * before the map opens, then every update of the shared player feed
 * (ADR-027) moves the marker, updates the distance, completes stops on
 * arrival and follows the player through portals.
 *
 * @module navigation/nav-player-poll
 */

import { debugInterpolation, debugNavigation, debugPlayerPoll } from '../debug.js';
import type { PlayerFeed } from '../map/player-feed.js';
import { withReportedPositions } from '../map/player-presence.js';
import type { Player } from '../map/player-schema.js';
import { fetchPlayers, getPlayerWorld } from '../map/players.js';
import { hasPositionMoved } from '../routing/navigation-helpers.js';
import type { RouteStop } from '../routing/route-stop.js';
import { sessionPart } from './nav-session.js';
import type { NavState } from './nav-state.js';

/** The player moved this far (blocks, on x or z) since the route was last planned: plan it again (ADR-050) */
const REROUTE_DISTANCE = 10;

/** A player's position as the navigation store keeps it */
interface NavPlayerPosition { x: number; y: number; z: number; world: string; yaw?: number | undefined }

/** Dependencies of {@link createNavPlayerPoll} */
export interface NavPlayerPollDeps {
    navigationStore: {
        isActive: boolean;
        /** The player navigation started for: the name field may change meanwhile (typing, another device) */
        playerName: string;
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
        /** The feed no longer has the player: no stop is reached from their last position */
        losePlayer: () => void;
        recalculateRouteFromPlayer: () => void;
        updatePlayerToNextLine: () => void;
        updateGameExtras: () => void;
    };
    playerPositionService: {
        pushSample: (name: string, sample: { x: number; y: number; z: number; yaw?: number | undefined; timestamp: number; inGame?: boolean | undefined }) => void;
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
 * Show "player not found" message in distance display
 * @param playerName - The navigated player, as typed when navigation started
 */
function showPlayerNotFound(playerName: string): void {
    const distanceDisplay = document.querySelector('#nav-dialog-distance');
    if (distanceDisplay) {
        const label = document.createElement('span');
        label.className = 'distance-label';
        label.textContent = `Player "${playerName}" not found`;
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
 * Keep the player's position, and show it to E2E tests
 * @param deps - Stores and handlers
 * @param position - The player's position
 */
function setPosition(deps: NavPlayerPollDeps, position: NavPlayerPosition): void {
    deps.navigationStore.setPlayerPosition(position);
    // For E2E tests: the dev server and `--mode e2e` builds show the last applied position
    if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
        globalThis.__currentPlayerPosition = position;
    }
}

/**
 * Give the player's marker a new position to glide to
 * @param deps - Stores and handlers
 * @param player - Player from the feed
 */
function pushSample(deps: NavPlayerPollDeps, player: Player): void {
    const service = deps.playerPositionService;
    service.pushSample(player.name, {
        x: player.position.x,
        y: player.position.y,
        z: player.position.z,
        yaw: player.rotation?.yaw,
        timestamp: performance.now(),
        inGame: player.game !== undefined,
    });
    const phase = service.getPhase(player.name) ?? 'idle';
    const velocity = service.getVelocity(player.name);
    debugInterpolation('sample pushed player=%s phase=%s vx=%.4f vz=%.4f',
        player.name, phase, velocity ? velocity.vx : 0, velocity ? velocity.vz : 0);
}

/**
 * The player went through a portal: show their new world
 * @param state - Shared navigation state
 * @param deps - Stores and handlers
 * @param player - Player from the feed
 * @param worlds - World they are in now, and world they were in
 * @param worlds.now - World they are in now
 * @param worlds.before - World they were in
 */
function handlePortalCrossing(state: NavState, deps: NavPlayerPollDeps, player: Player, worlds: { now: string; before: string }): void {
    debugNavigation('Player crossed portal from %s to %s, auto-switching view', worlds.before, worlds.now);
    deps.navigationStore.setViewWorld(worlds.now);
    // The marker jumps to the new world instead of gliding there
    deps.playerPositionService.resetPlayer(player.name);
    deps.renderViewWorldButtons();

    if (state.map && state.mapWorld !== worlds.now) {
        // The new map draws the route and the player itself, framed once the Route view shows it
        deps.navMapHandler.initNavigationMapDialog(state.currentWorldRoute);
    }
}

/**
 * Fetch where the player is before the map opens
 * @param deps - Stores and handlers
 * @param playerName - The player, lowercased
 */
async function fetchInitialPlayerPosition(deps: NavPlayerPollDeps, playerName: string): Promise<void> {
    const { navigationStore } = deps;
    try {
        // The game mod's position, when it reports, over the map server's
        const players = withReportedPositions(await fetchPlayers());
        const player = players.find(candidate => candidate.name.toLowerCase() === playerName);
        if (!player) { return; }

        const position = toNavPosition(player);
        setPosition(deps, position);
        if (navigationStore.viewWorldMode === 'auto') {
            navigationStore.setViewWorld(position.world);
            deps.renderViewWorldButtons();
        }
        deps.playerPositionService.pushSample(player.name, {
            x: position.x, y: position.y, z: position.z, yaw: position.yaw, timestamp: performance.now(), inGame: player.game !== undefined,
        });
        debugNavigation('Initial player position world=%s x=%d y=%d z=%d', position.world, position.x, position.y, position.z);
    } catch (error) {
        debugNavigation('Failed to get initial player position: %s', error);
        console.warn('Failed to get initial player position:', error);
    }
}

/**
 * Create the player tracking of live navigation.
 * @param state - Shared navigation state (holds the feed subscription)
 * @param deps - Stores and handlers
 * @returns Tracking controls
 */
export function createNavPlayerPoll(state: NavState, deps: NavPlayerPollDeps): NavPlayerPoll {
    const { navigationStore } = deps;
    /** Where the navigation last planned its route from: walking past REROUTE_DISTANCE plans it again, however slowly */
    const planning = sessionPart((): { from: NavPlayerPosition | undefined } => ({ from: undefined }));

    function handleFoundPlayer(player: Player, previousPosition: NavPlayerPosition | undefined): void {
        const position = toNavPosition(player);
        setPosition(deps, position);
        state.session.game = player.game;

        const previousWorld = previousPosition?.world;
        const crossedPortal = previousWorld !== undefined && previousWorld !== position.world;
        const updates = deps.navUpdatesHandler;
        if (navigationStore.viewWorldMode === 'auto' && crossedPortal) {
            handlePortalCrossing(state, deps, player, { now: position.world, before: previousWorld });
        }

        pushSample(deps, player);
        updates.updatePlayerMarker();
        updates.updateLiveDistance();
        updates.checkAutoAdvance();
        updates.updateGameExtras();
        deps.updateNearbyShopTooltip();

        const currentPos = navigationStore.playerPosition;
        if (!currentPos) { return; }
        const planned = planning(state.session);
        if (planned.from?.world !== currentPos.world || hasPositionMoved(planned.from, currentPos, REROUTE_DISTANCE)) {
            planned.from = currentPos;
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
        const name = navigationStore.playerName.trim().toLowerCase();
        if (!name || !state.map || !navigationStore.isActive) { return; }

        const player = players.find(candidate => candidate.name.toLowerCase() === name);
        if (!player) {
            debugPlayerPoll('Player not found: %s', name);
            // Offline, or the map server can't be reached (the feed then gets no players)
            deps.navUpdatesHandler.losePlayer();
            showPlayerNotFound(navigationStore.playerName);
            return;
        }
        const previousPosition = navigationStore.playerPosition;
        debugPlayerPoll('Player found name=%s world=%s x=%d z=%d prevWorld=%s',
            player.name, player.world, player.position.x, player.position.z, previousPosition?.world);
        handleFoundPlayer(player, previousPosition);
    }

    function stopTracking(): void {
        state.stopPlayerFeed?.();
        state.stopPlayerFeed = undefined;
    }

    return {
        fetchInitialPlayerPosition: playerName => fetchInitialPlayerPosition(deps, playerName),
        startTracking(feed) {
            stopTracking();
            state.stopPlayerFeed = feed.subscribe(onPlayers);
        },
        stopTracking,
    };
}
