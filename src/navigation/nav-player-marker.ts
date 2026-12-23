/**
 * The navigating player's marker on the navigation map (a dot at their
 * position, with how they travel when the game mod says it: nav-game-extras.ts,
 * and a beam the way they look), the frame loop that moves it
 * smoothly (the line to the next stop starting where it is drawn), and
 * keeping the map centred on the player.
 *
 * @module navigation/nav-player-marker
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { debugInterpolation } from '../debug.js';
import { leaflet } from '../map/leaflet.js';
import { setViewAsApp } from '../map/map-camera.js';
import { toLeafletCoordsRelative } from '../map/map-math.js';
import { TILE_CONFIG } from '../map/tile-loader.js';
import { isNether } from '../map/worlds.js';
import { renderToElement } from '../rendering/render.js';
import { getZoomForHeight } from '../routing/navigation-helpers.js';
import { toViewCoords } from '../routing/route-optimizer.js';
import { startNextStopLineAt } from './nav-next-stop-line.js';
import type { NavState } from './nav-state.js';

/** Player marker, in pixels: the reach of the view beam around the dot */
const MARKER_SIZE = 88;
/** Player marker stacks above the route markers */
const MARKER_Z_INDEX = 1000;
/** Minecraft yaw 0 faces south; the beam points up (north) at 0° */
const YAW_TO_BEAM_DEGREES = 180;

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
    /** Centre the map on the player when following them; false when not following or without a position */
    centerMapOnPlayer: () => boolean;
}

/**
 * Put a place of the view world in the middle of the map, at the zoom of the player's altitude
 * (the zoom follows flying and climbing); nothing happens when the map shows it already
 * @param state - Shared navigation state (the map and its centre tile)
 * @param view - The place, in the view world's blocks
 * @param view.x - Its x
 * @param view.z - Its z
 * @param y - The player's altitude
 */
function followOnMap(state: NavState, view: { x: number; z: number }, y: number): void {
    if (!state.map) { return; }
    const { lat, lng } = toLeafletCoordsRelative(view.x, view.z, state.centerTileX, state.centerTileZ, TILE_CONFIG.tileSize);
    setViewAsApp(state.map, [lat, lng], getZoomForHeight(y));
}

/**
 * Draw the player's marker at a point, and start the line to the next stop
 * there: the one way the marker moves, so the line never leaves it (ADR-065 §6)
 * @param state - Shared navigation state (the line)
 * @param marker - The player's marker
 * @param latLng - Where it goes
 */
function placeMarker(state: NavState, marker: L.Marker, latLng: L.LatLngTuple): void {
    marker.setLatLng(latLng);
    startNextStopLineAt(state.nextStopLine, marker.getLatLng());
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

    /**
     * Point the view beam the way the player looks, or hide it
     * @param yaw - Minecraft yaw in degrees; undefined when the direction is unknown
     */
    function showHeading(yaw: number | undefined): void {
        const element = state.playerMarker?.getElement();
        if (!element) { return; }
        element.classList.toggle('nav-player-marker--no-heading', yaw === undefined);
        if (yaw !== undefined) { element.style.setProperty('--heading', `${yaw + YAW_TO_BEAM_DEGREES}deg`); }
    }

    function updatePlayerMarker(): void {
        const playerPos = navigationStore.playerPosition;
        if (!state.map || !playerPos) { return; }

        const displayCoords = toViewCoords(playerPos.x, playerPos.z, playerPos.world, navigationStore.viewWorld);
        const { lat, lng } = toLatLng(displayCoords.x, displayCoords.z);
        // Made once and then only moved: a new icon would replace the element and lose the heading for a frame
        if (state.playerMarker) {
            placeMarker(state, state.playerMarker, [lat, lng]);
            state.playerMarker.setOpacity(1);
        } else {
            const icon = leaflet().divIcon({
                className: 'nav-player-marker',
                html: renderToElement(html`<span class="nav-player-beam"></span><span class="nav-player-dot"></span>`),
                iconSize: [MARKER_SIZE, MARKER_SIZE],
                iconAnchor: [MARKER_SIZE / 2, MARKER_SIZE / 2],
            });
            state.playerMarker = leaflet().marker([lat, lng], { icon, interactive: false, keyboard: false, zIndexOffset: MARKER_Z_INDEX }).addTo(state.map);
        }
        state.playerMarker.getElement()?.classList.toggle('nav-player-marker--nether', isNether(playerPos.world));
        showHeading(playerPos.yaw);
    }

    function updatePlayerMarkerPosition(displayX: number, displayZ: number, yaw?: number): void {
        if (!state.playerMarker || !state.map) { return; }
        const { lat, lng } = toLatLng(displayX, displayZ);
        placeMarker(state, state.playerMarker, [lat, lng]);
        if (yaw !== undefined) { showHeading(yaw); }
    }

    function moveToInterpolatedPosition(): void {
        const playerPos = navigationStore.playerPosition;
        const playerName = navigationStore.playerName;
        if (!playerPos || !state.map || !playerName) { return; }

        const displayPos = deps.playerPositionService.getPositionAt(playerName, performance.now());
        if (!displayPos) { return; }
        const viewCoords = toViewCoords(displayPos.x, displayPos.z, playerPos.world, navigationStore.viewWorld);

        if (navigationStore.mode === 'follow') {
            // The map pans to the interpolated position (the spring smooths the pan, not the
            // marker): the marker stays in the middle of the map
            followOnMap(state, viewCoords, playerPos.y);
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

    function centerMapOnPlayer(): boolean {
        const playerPos = navigationStore.playerPosition;
        if (!state.map || !playerPos || navigationStore.mode !== 'follow') { return false; }
        // Snap to the position; the frame loop pans smoothly from there
        followOnMap(state, toViewCoords(playerPos.x, playerPos.z, playerPos.world, navigationStore.viewWorld), playerPos.y);
        return true;
    }

    return { updatePlayerMarker, updatePlayerMarkerPosition, startNavAnimationLoop, stopNavAnimationLoop, centerMapOnPlayer };
}
