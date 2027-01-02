/**
 * Navigation updates module — what changes as the player moves: route
 * recalculation, distance display, auto-advance, player marker, animation
 * loop and map centering.
 *
 * All functions operate on the shared NavState + external deps; the route
 * layers and the player marker are in their own modules.
 *
 * @module navigation/nav-updates
 */

import { html, type TemplateResult } from 'lit-html';

import { loadOnceKeeping } from '../app/load-once.js';
import { getResultTitle } from '../formatting.js';
import type { GameReport } from '../map/player-schema.js';
import { getWorldId } from '../map/worlds.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { describeHeightToStop, describeTimeToStop } from '../routing/navigation-helpers.js';
import { calculateRouteDistance } from '../routing/route-distance.js';
import type { RouteStop } from '../routing/route-stop.js';
import { describeTradeLine } from '../trade-line.js';
import { createNavArrival, type NavArrivalDeps } from './nav-arrival.js';
import type { NavLook, NavLookDeps } from './nav-game-extras.js';
import { createNavPlayerMarker, type NavPlayerMarker, type NavPlayerMarkerDeps } from './nav-player-marker.js';
import { createNavRouteLayers, type NavRouteLayers, type NavRouteLayersDeps } from './nav-route-layers.js';
import type { NavState } from './nav-state.js';

// ============================================================================
// Dependencies and handler interface
// ============================================================================

/** Dependencies injected by main.ts */
export interface NavUpdatesDeps extends NavRouteLayersDeps, NavPlayerMarkerDeps, NavLookDeps, NavArrivalDeps {
    navigationStore: NavRouteLayersDeps['navigationStore'] & NavPlayerMarkerDeps['navigationStore'] & {
        /** The navigating player's name */
        playerName: string;
    };
    routeProgress: NavRouteLayersDeps['routeProgress'] & {
        markStopComplete: (key: string) => void;
        /** Called after every change of the completed stops, on any device */
        onProgressChange: (listener: () => void) => void;
    };
    /** Not used here; main.ts still passes it */
    cartStore: {
        items: { trade: { x: number; z: number; world: string; resultName: string; item1: { amount: number }; costName: string; resultAmount: number; y: number }; quantity: number }[];
    };
    renderCartDialog: () => void;
}

/** Public API returned by the factory */
export interface NavUpdatesHandler extends NavRouteLayers, NavPlayerMarker {
    /** Show how the player travels and the shop they look at, while the game mod says it */
    updateGameExtras: () => void;
    /** Draw the player's marker, the line to the next stop and the game's extras (a new map) */
    drawPlayerLayers: () => void;
    updateLiveDistance: () => void;
    checkAutoAdvance: () => void;
    /** The feed no longer has the player: no stop is reached from their last position */
    losePlayer: () => void;
}

/**
 * Build the distance-to-next-stop display.
 *
 * @param playerPos - Current player position
 * @param playerPos.x - Player X coordinate
 * @param playerPos.y - Player Y coordinate
 * @param playerPos.z - Player Z coordinate
 * @param playerPos.world - Player world identifier
 * @param stop - The next route stop
 * @param game - What the game mod says besides the position; undefined while the map server gives it
 * @returns Distance templates for inline display and expanded dialog
 */
function buildStopDistance(
    playerPos: { x: number; y: number; z: number; world: string },
    stop: RouteStop,
    game: GameReport | undefined,
): { distance: TemplateResult; dialog: TemplateResult } {
    const isNetherShop = getWorldId(stop.world).includes('nether');
    const distance = calculateRouteDistance(
        playerPos.x, playerPos.z, playerPos.world,
        stop.x, stop.z, stop.world,
    );
    const itemName = stop.cartItem ? getResultTitle(stop.cartItem.trade) : 'Next stop';
    const quantity = stop.cartItem?.quantity ?? 1;
    // How far up or down, when the player must climb or drop to reach it
    const height = describeHeightToStop(playerPos, stop);
    const time = describeTimeToStop(distance, game?.speed, playerPos.world);
    const distanceText = [`${Math.round(distance).toLocaleString()} blocks`, height].filter(Boolean).join(' ');
    const distanceWithTime = [distanceText, time].filter(Boolean).join(' · ');
    const worldIndicator = isNetherShop ? '🔥 ' : '';
    const distanceLine = html`<span class="distance-label">→ ${worldIndicator}${itemName}:</span><span class="distance-value">${distanceWithTime}</span>`;

    const coordsText = isNetherShop
        ? `${stop.x}, ${stop.y}, ${stop.z} (Nether → OW: ${stop.displayX}, ${stop.displayZ})`
        : `${stop.x}, ${stop.y}, ${stop.z}`;
    // What to hand over and get at the stop in all, give → get
    const buyText = stop.cartItem ? tradeLineTemplate(describeTradeLine(stop.cartItem.trade, { times: quantity })) : itemName;
    const dialog = html`
        <div class="nav-info-row">
            <span class="nav-info-label">${icon('pin')}</span>
            <span class="nav-info-coords">${coordsText}</span>
        </div>
        <div class="nav-info-row">
            <span class="nav-info-label">${icon('cart')}</span>
            <span class="nav-info-item">${worldIndicator}${buyText}</span>
        </div>
        <div class="nav-info-row">
            <span class="nav-info-label">${icon('arrowUpRight')}</span>
            <span class="nav-info-distance">${distanceWithTime}</span>
        </div>
        ${sourceRow(game)}
    `;
    return { distance: distanceLine, dialog };
}

/**
 * Where the player's position comes from: the game mod (exact, at once) or the map server (seconds late)
 * @param game - What the game mod says; undefined while the map server gives the position
 * @returns A muted row
 */
function sourceRow(game: GameReport | undefined): TemplateResult {
    return html`
        <div class="nav-info-row nav-info-source" data-source=${game ? 'game' : 'map'}>
            <span class="nav-info-label">${icon('target')}</span>
            <span>${game ? 'Position from the game' : 'Position from the map server'}</span>
        </div>
    `;
}

/**
 * What only the game mod's reports show (nav-game-extras.ts), loaded the
 * first time the game says how the player travels or what they look at
 * @param state - Shared navigation state
 * @param deps - View world and the trades
 * @returns Function that brings the marker's travel icon and the look ring up to date
 */
function createGameExtras(state: NavState, deps: NavLookDeps): () => void {
    const extras = loadOnceKeeping(() => import('./nav-game-extras.js'));
    let look: NavLook | undefined;
    return () => {
        const shown = state.session.game?.travel !== undefined || state.session.game?.look !== undefined;
        // Nothing to show, and nothing was ever drawn
        if (!shown && !extras.loaded()) { return; }
        extras.use(({ createNavLook, showTravel }) => {
            look ??= createNavLook(state, deps);
            look.updateLook();
            showTravel(state.playerMarker?.getElement(), state.session.game?.travel);
        }, (error: unknown) => { console.warn('Failed to load what the game mod shows on the navigation map:', error); });
    };
}

// ============================================================================
// Factory
// ============================================================================

/**
 * Create the navigation updates handler.
 *
 * @param state  Shared mutable NavState
 * @param deps   Callbacks and stores from main.ts
 * @returns Handler object with navigation update functions
 */
export function createNavUpdatesHandler(state: NavState, deps: NavUpdatesDeps): NavUpdatesHandler {
    const { navigationStore } = deps;
    const routeLayers = createNavRouteLayers(state, deps);
    const playerMarker = createNavPlayerMarker(state, deps);
    const updateGameExtras = createGameExtras(state, deps);

    function updateLiveDistance(): void {
        const playerPos = navigationStore.playerPosition;
        if (!playerPos) { return; }

        const route = state.currentRoute.length > 0 ? state.currentRoute : deps.computeRoute(playerPos, true);
        const complete = html`<span class="distance-label">Route complete! 🎉</span>`;
        const currentStop = route[0];
        const { distance, dialog } = currentStop
            ? buildStopDistance(playerPos, currentStop, state.session.game)
            : { distance: complete, dialog: complete };

        const liveDistance = document.querySelector('#nav-live-distance');
        const dialogDistance = document.querySelector('#nav-dialog-distance');
        if (liveDistance) { replaceContent(liveDistance, distance); }
        if (dialogDistance) { replaceContent(dialogDistance, dialog); }
    }

    const { checkAutoAdvance, losePlayer } = createNavArrival(state, deps, () => {
        // The open stops without this one, redrawn: the next stop is now the first of them
        routeLayers.recalculateRouteFromPlayer();
        routeLayers.updatePlayerToNextLine();
        updateLiveDistance();
        deps.renderCartDialog();
    });

    return {
        ...routeLayers,
        ...playerMarker,
        updateGameExtras,
        drawPlayerLayers: () => {
            playerMarker.updatePlayerMarker();
            routeLayers.updatePlayerToNextLine();
            updateGameExtras();
        },
        updateLiveDistance,
        checkAutoAdvance,
        losePlayer,
    };
}