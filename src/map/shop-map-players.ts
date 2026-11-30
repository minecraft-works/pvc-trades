/**
 * Players on the shop map: polling their positions (paused while the page is
 * hidden), the frame loop that moves their markers, clicking and selecting a
 * player, and flying the map to them.
 *
 * @module map/shop-map-players
 */

import type * as L from 'leaflet';

import { createVisibilityPoller } from '../polling/visibility-poller.js';
import { playerPositionService } from '../stores/player-position-service.js';
import type { Player } from '../types.js';
import { leaflet } from './leaflet.js';
import { getFlightSeconds, getWorldDisplayName, toLeafletCoordsRelative } from './map-math.js';
import { createPlayerLayer } from './player-layer.js';
import { fetchPlayers, filterPlayersByWorld, getPlayerWorld, PLAYER_FETCH_TIMEOUT_MS } from './players.js';
import type { ShopMapTiles } from './shop-map-tiles.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';

/** Most a press may move and still count as a click on a player, in pixels */
const PLAYER_CLICK_SLOP_PX = 6;
/** Underlay is started this much around a flight's route (0.5 = half its size on each side) */
const FLIGHT_UNDERLAY_PADDING = 0.5;

/** Options for {@link createShopMapPlayers} */
export interface ShopMapPlayersOptions {
    readonly map: L.Map;
    /** Map dialog: holds the rim markers and receives the clicks */
    readonly dialog: HTMLDialogElement;
    /** Label that shows the selected player's coordinates */
    readonly coordsElement: HTMLElement;
    readonly worldId: string;
    /** Tile the map's coordinates are relative to */
    readonly center: CenterTile;
    readonly tiles: ShopMapTiles;
    /** Time between player polls */
    readonly refreshMs: number;
    /** Stacking of player markers relative to other markers */
    readonly zIndexOffset: number;
    /** Aborted when the map closes: removes the listeners */
    readonly signal: AbortSignal;
    /** Called when a player on the map is clicked */
    readonly onPlayerClick: (name: string) => void;
}

/** Public API */
export interface ShopMapPlayers {
    /** Highlight a player and fly there, or clear the selection */
    select: (name: string | undefined) => void;
    /** Stop polling and the frame loop, and remove the markers */
    dispose: () => void;
}

/**
 * Feed fetched positions to the interpolators that smooth the markers' motion
 * @param players - Players just fetched
 */
function pushSamples(players: readonly Player[]): void {
    const now = performance.now();
    for (const player of players) {
        playerPositionService.pushSample(player.name, {
            x: player.position.x,
            y: player.position.y,
            z: player.position.z,
            yaw: player.rotation?.yaw,
            timestamp: now,
        });
    }
}

/**
 * Clicking a player (dot or name, on the map or on its rim) selects them.
 * Players move under the pointer and rim markers sit outside the map, so the
 * press is tracked on the dialog rather than on each marker.
 * @param dialog - Map dialog
 * @param onPlayerClick - Called with the clicked player's name
 * @param signal - Removes the listeners when aborted
 */
function listenForPlayerClicks(dialog: HTMLDialogElement, onPlayerClick: (name: string) => void, signal: AbortSignal): void {
    let pressed: { name: string; x: number; y: number } | undefined;
    dialog.addEventListener('pointerdown', event => {
        const name = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-player]')?.dataset.player : undefined;
        pressed = name === undefined ? undefined : { name, x: event.clientX, y: event.clientY };
    }, { capture: true, signal });
    dialog.addEventListener('pointerup', event => {
        if (pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= PLAYER_CLICK_SLOP_PX) {
            onPlayerClick(pressed.name);
        }
        pressed = undefined;
    }, { capture: true, signal });
}

/**
 * Show the players of a shop map's world and keep them moving.
 * @param options - Map, dialog, world and polling settings
 * @returns Player controls
 */
export function createShopMapPlayers(options: ShopMapPlayersOptions): ShopMapPlayers {
    const { map, dialog, coordsElement, worldId, center, tiles, refreshMs, signal } = options;
    let players: Player[] = [];
    let selected: string | undefined;
    let frameId: number | undefined;
    /** True between a zoom animation's start and end; markers are not moved then */
    let zoomAnimating = false;

    function getCoords(player: Player): L.LatLngLiteral {
        const position = playerPositionService.getCurrentPosition(player.name) ?? player.position;
        return toLeafletCoordsRelative(position.x, position.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
    }

    // Players keep their markers; the frame loop moves them (see player-layer.ts)
    const layer = createPlayerLayer({ map, getCoords, rim: dialog, zIndexOffset: options.zIndexOffset });

    /** While a player is selected, the coordinates label follows them */
    function showSelectedCoords(): void {
        const player = players.find(candidate => candidate.name === selected);
        if (!player) { return; }
        const position = playerPositionService.getCurrentPosition(player.name) ?? player.position;
        const [x, y, z] = [position.x, position.y, position.z].map(value => Math.round(value));
        const text = `${getWorldDisplayName(getPlayerWorld(player))}: ${x}, ${y}, ${z}`;
        if (coordsElement.textContent !== text) { coordsElement.textContent = text; }
    }

    function tick(): void {
        // During a zoom animation Leaflet slides the markers; moving them here would fight it
        if (!zoomAnimating) {
            layer.update();
            showSelectedCoords();
        }
        frameId = requestAnimationFrame(tick);
    }

    async function refresh(pollSignal: AbortSignal): Promise<void> {
        const fetched = await fetchPlayers(pollSignal);
        // The map may have closed while the request was in flight
        if (pollSignal.aborted || signal.aborted) { return; }
        players = fetched;
        pushSamples(fetched);
        layer.setPlayers(filterPlayersByWorld(fetched, worldId));
    }

    /**
     * Fly to where a player is now: zoom out, travel, zoom back in to the
     * current zoom. Nearby players need little or no zoom-out.
     * @param name - Player to fly to
     */
    function flyTo(name: string): void {
        const player = players.find(candidate => candidate.name === name);
        if (!player) { return; }
        const destination = leaflet().latLng(getCoords(player));
        const zoom = map.getZoom();
        // Fetch the destination's tiles, and start the coarse underlay around the
        // route so the zoomed-out middle of the flight isn't empty. Not more than
        // that: a big batch of requests delays the destination's tiles.
        tiles.prefetchView(destination, zoom);
        tiles.loadUnderlay(map.getBounds().extend(destination).pad(FLIGHT_UNDERLAY_PADDING));
        const distancePx = map.latLngToContainerPoint(destination).distanceTo(map.getSize().divideBy(2));
        map.flyTo(destination, zoom, { duration: getFlightSeconds(distancePx, map.getSize().x) });
    }

    map.on('zoomanim', () => { zoomAnimating = true; });
    map.on('zoomend', () => { zoomAnimating = false; });
    listenForPlayerClicks(dialog, options.onPlayerClick, signal);

    const poller = createVisibilityPoller({ intervalMs: refreshMs, timeoutMs: PLAYER_FETCH_TIMEOUT_MS, run: refresh });
    void poller.pollNow().then(() => {
        if (!signal.aborted) { frameId ??= requestAnimationFrame(tick); }
    });
    poller.start();

    return {
        select(name) {
            selected = name;
            layer.setSelected(name);
            if (name === undefined) { return; }
            showSelectedCoords();
            flyTo(name);
        },
        dispose() {
            poller.stop();
            if (frameId !== undefined) { cancelAnimationFrame(frameId); }
            frameId = undefined;
            layer.remove();
            playerPositionService.clear();
        },
    };
}
