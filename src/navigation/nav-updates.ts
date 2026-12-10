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

import { getResultTitle } from '../formatting.js';
import { getWorldId } from '../map/worlds.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { calculateRouteDistance } from '../routing/route-distance.js';
import { getTradeKey } from '../trade-key.js';
import { describeTradeLine } from '../trade-line.js';
import type { RouteStop } from '../types.js';
import { createNavPlayerMarker, type NavPlayerMarker, type NavPlayerMarkerDeps } from './nav-player-marker.js';
import { createNavRouteLayers, type NavRouteLayers, type NavRouteLayersDeps } from './nav-route-layers.js';
import type { NavState } from './nav-state.js';

/** Navigation-related thresholds and timing */
const NAVIGATION = {
    /** Distance in blocks to auto-complete a shop stop */
    ARRIVAL_THRESHOLD: 8,
    /** Distance in blocks to show nearby shop tooltip */
    NEARBY_THRESHOLD: 100,
    /** Distance in blocks to trigger route recalculation */
    RECALCULATION_THRESHOLD: 10,
} as const;

// ============================================================================
// Dependencies and handler interface
// ============================================================================

/** Dependencies injected by main.ts */
export interface NavUpdatesDeps extends NavRouteLayersDeps, NavPlayerMarkerDeps {
    navigationStore: NavRouteLayersDeps['navigationStore'] & NavPlayerMarkerDeps['navigationStore'] & {
        markStopComplete: (key: string) => void;
    };
    /** Not used here; main.ts still passes it */
    cartStore: {
        items: { trade: { x: number; z: number; world: string; resultName: string; item1: { amount: number }; costName: string; resultAmount: number; y: number }; quantity: number }[];
    };
    renderCartDialog: () => void;
}

/** Public API returned by the factory */
export interface NavUpdatesHandler extends NavRouteLayers, NavPlayerMarker {
    updateLiveDistance: () => void;
    checkAutoAdvance: () => void;
}

/**
 * Build the distance-to-next-stop display.
 *
 * @param playerPos - Current player position
 * @param playerPos.x - Player X coordinate
 * @param playerPos.z - Player Z coordinate
 * @param playerPos.world - Player world identifier
 * @param stop - The next route stop
 * @returns Distance templates for inline display and expanded dialog
 */
function buildStopDistance(
    playerPos: { x: number; z: number; world: string },
    stop: RouteStop,
): { distance: TemplateResult; dialog: TemplateResult } {
    const isNetherShop = getWorldId(stop.world).includes('nether');
    const distance = calculateRouteDistance(
        playerPos.x, playerPos.z, playerPos.world,
        stop.x, stop.z, stop.world,
    );
    const itemName = stop.cartItem ? getResultTitle(stop.cartItem.trade) : 'Next stop';
    const quantity = stop.cartItem?.quantity ?? 1;
    const distanceText = Math.round(distance).toLocaleString();
    const worldIndicator = isNetherShop ? '🔥 ' : '';
    const distanceLine = html`<span class="distance-label">→ ${worldIndicator}${itemName}:</span><span class="distance-value">${distanceText} blocks</span>`;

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
            <span class="nav-info-distance">${distanceText} blocks</span>
        </div>
    `;
    return { distance: distanceLine, dialog };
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

    function updateLiveDistance(): void {
        const playerPos = navigationStore.playerPosition;
        if (!playerPos) { return; }

        const route = state.currentRoute.length > 0 ? state.currentRoute : deps.computeRoute(playerPos, true);
        const complete = html`<span class="distance-label">Route complete! 🎉</span>`;
        const currentStop = route[0];
        const { distance, dialog } = currentStop
            ? buildStopDistance(playerPos, currentStop)
            : { distance: complete, dialog: complete };

        const liveDistance = document.querySelector('#nav-live-distance');
        const dialogDistance = document.querySelector('#nav-dialog-distance');
        if (liveDistance) { replaceContent(liveDistance, distance); }
        if (dialogDistance) { replaceContent(dialogDistance, dialog); }
    }

    function checkAutoAdvance(): void {
        const playerPos = navigationStore.playerPosition;
        if (!playerPos || state.currentRoute.length === 0) { return; }

        const currentStop = state.currentRoute.find(stop =>
            stop.cartItem && !navigationStore.progress.completedKeys.has(getTradeKey(stop.cartItem.trade)),
        );
        if (!currentStop?.cartItem) { return; }

        const distance = calculateRouteDistance(
            playerPos.x, playerPos.z, playerPos.world,
            currentStop.x, currentStop.z, currentStop.world,
        );
        const yDistance = Math.abs(playerPos.y - currentStop.y);
        if (distance >= NAVIGATION.ARRIVAL_THRESHOLD || yDistance >= NAVIGATION.ARRIVAL_THRESHOLD) { return; }

        navigationStore.markStopComplete(getTradeKey(currentStop.cartItem.trade));
        routeLayers.updateRouteMarkersForCompletion();
        routeLayers.updatePlayerToNextLine();
        updateLiveDistance();
        deps.renderCartDialog();
    }

    return {
        ...routeLayers,
        ...playerMarker,
        updateLiveDistance,
        checkAutoAdvance,
    };
}
