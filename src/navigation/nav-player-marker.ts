/**
 * The navigating player's arrow on the navigation map, the frame loop that
 * moves it smoothly, and keeping the map centred on the player.
 *
 * @module navigation/nav-player-marker
 */

import { debugInterpolation } from '../debug.js';
import { leaflet } from '../map/leaflet.js';
import { toLeafletCoordsRelative } from '../map/map-math.js';
import { TILE_CONFIG } from '../map/tile-loader.js';
import { isNether } from '../map/worlds.js';
import { getZoomForHeight } from '../routing/navigation-helpers.js';
import { toViewCoords } from '../routing/route-optimizer.js';
import type { NavState } from './nav-state.js';

/** Player arrow, in pixels */
const ARROW_SIZE = 26;
/** Player arrow stacks above the route markers */
const ARROW_Z_INDEX = 1000;
/** Minecraft yaw 0 faces south; the arrow points up (north) at 0° */
const YAW_TO_ARROW_DEGREES = 180;

/** Dependencies of {@link createNavPlayerMarker} */
export interface NavPlayerMarkerDeps {
    navigationStore: {
        playerPosition: { x: number; y: number; z: number; world: string; yaw?: number | undefined } | undefined;
        playerName: string;
        mode: 'follow' | 'manual';
        viewWorld: string;
    };
    playerPositionService: {
        getPositionAt: (name: string, timestamp: number) => { x: number; z: number; yaw?: number | undefined } | undefined;
    };
}

/** Public API */
export interface NavPlayerMarker {
    updatePlayerMarker: () => void;
    updatePlayerMarkerPosition: (displayX: number, displayZ: number, yaw?: number) => void;
    startNavAnimationLoop: () => void;
    stopNavAnimationLoop: () => void;
    centerMapOnPlayer: () => void;
}

/**
 * Create the player arrow controls.
 * @param state - Shared navigation state
 * @param deps - Navigation store and interpolated player positions
 * @returns Player arrow controls
 */
export function createNavPlayerMarker(state: NavState, deps: NavPlayerMarkerDeps): NavPlayerMarker {
    const { navigationStore } = deps;

    function toLatLng(viewX: number, viewZ: number): { lat: number; lng: number } {
        return toLeafletCoordsRelative(viewX, viewZ, state.centerTileX, state.centerTileZ, TILE_CONFIG.tileSize);
    }

    function updatePlayerMarker(): void {
        const playerPos = navigationStore.playerPosition;
        if (!state.map || !playerPos) { return; }

        const displayCoords = toViewCoords(playerPos.x, playerPos.z, playerPos.world, navigationStore.viewWorld);
        const { lat, lng } = toLatLng(displayCoords.x, displayCoords.z);
        const rotation = playerPos.yaw === undefined ? 0 : playerPos.yaw + YAW_TO_ARROW_DEGREES;
        const icon = leaflet().divIcon({
            className: `nav-player-marker${isNether(playerPos.world) ? ' nav-player-marker--nether' : ''}`,
            html: `<div class="nav-player-arrow" style="transform: rotate(${rotation}deg)"></div>`,
            iconSize: [ARROW_SIZE, ARROW_SIZE],
            iconAnchor: [ARROW_SIZE / 2, ARROW_SIZE / 2],
        });

        if (state.playerMarker) {
            state.playerMarker.setLatLng([lat, lng]);
            state.playerMarker.setOpacity(1);
            state.playerMarker.setIcon(icon);
        } else {
            state.playerMarker = leaflet().marker([lat, lng], { icon, zIndexOffset: ARROW_Z_INDEX }).addTo(state.map);
        }
    }

    function updatePlayerMarkerPosition(displayX: number, displayZ: number, yaw?: number): void {
        if (!state.playerMarker || !state.map) { return; }
        const { lat, lng } = toLatLng(displayX, displayZ);
        state.playerMarker.setLatLng([lat, lng]);

        if (yaw !== undefined) {
            const arrow = state.playerMarker.getElement()?.querySelector<HTMLElement>('.nav-player-arrow');
            if (arrow) { arrow.style.transform = `rotate(${yaw + YAW_TO_ARROW_DEGREES}deg)`; }
        }
    }

    function moveToInterpolatedPosition(): void {
        const playerPos = navigationStore.playerPosition;
        const playerName = navigationStore.playerName;
        if (!playerPos || !state.map || !playerName) { return; }

        const displayPos = deps.playerPositionService.getPositionAt(playerName, performance.now());
        if (!displayPos) { return; }
        const viewCoords = toViewCoords(displayPos.x, displayPos.z, playerPos.world, navigationStore.viewWorld);

        if (navigationStore.mode === 'follow') {
            // Pan the map to the interpolated position — spring smoothness is applied
            // to the pan, not to the marker. The marker always stays at the same
            // Leaflet coordinates as the map center, appearing fixed/sticky.
            // Zoom is recalculated from hero Y each frame so altitude changes
            // (e.g. flying, climbing) update the zoom level continuously.
            const { lat, lng } = toLatLng(viewCoords.x, viewCoords.z);
            state.map.setView([lat, lng], getZoomForHeight(playerPos.y), { animate: false });
        }

        updatePlayerMarkerPosition(viewCoords.x, viewCoords.z, displayPos.yaw);
    }

    function stopNavAnimationLoop(): void {
        if (state.animationFrameId !== undefined) {
            cancelAnimationFrame(state.animationFrameId);
            state.animationFrameId = undefined;
            debugInterpolation('Animation loop stopped');
        }
    }

    function startNavAnimationLoop(): void {
        stopNavAnimationLoop();
        const tick = (): void => {
            moveToInterpolatedPosition();
            state.animationFrameId = requestAnimationFrame(tick);
        };
        state.animationFrameId = requestAnimationFrame(tick);
        debugInterpolation('Animation loop started');
    }

    function centerMapOnPlayer(): void {
        const playerPos = navigationStore.playerPosition;
        if (!state.map || !playerPos) { return; }
        const displayCoords = toViewCoords(playerPos.x, playerPos.z, playerPos.world, navigationStore.viewWorld);
        const { lat, lng } = toLatLng(displayCoords.x, displayCoords.z);
        // Snap to position; the animation loop provides frame-by-frame smooth panning
        // from this point onward via spring interpolation.
        state.map.setView([lat, lng], getZoomForHeight(playerPos.y), { animate: false });
    }

    return { updatePlayerMarker, updatePlayerMarkerPosition, startNavAnimationLoop, stopNavAnimationLoop, centerMapOnPlayer };
}
