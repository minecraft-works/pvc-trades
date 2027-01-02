/**
 * The route's stops on the navigation map: one marker per stop, numbered in
 * route order (a check when collected, marked when sold out), kept by the stop's key. Redrawing
 * the route (the order changed as the player walked, a stop collected)
 * updates the markers in place: a marker's element, its open tooltip and its
 * keyboard focus stay; only stops that left the route are removed (ADR-065).
 *
 * @module navigation/nav-stop-markers
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { leaflet } from '../map/leaflet.js';
import { toLeafletCoordsRelative } from '../map/map-math.js';
import { TILE_CONFIG } from '../map/tile-loader.js';
import { isNether } from '../map/worlds.js';
import { renderToElement } from '../rendering/render.js';
import { buildMarkerContent, buildStopTooltip } from '../routing/navigation-helpers.js';
import { toViewCoords } from '../routing/route-optimizer.js';
import type { RouteStop } from '../routing/route-stop.js';
import { getTradeKey } from '../trade-key.js';

/** Route stop marker, in pixels */
const STOP_MARKER_SIZE = 36;

/** A stop's marker and what it shows now */
export interface StopMarker {
    readonly marker: L.Marker;
    /** The stop as last drawn: its tooltip and clicks use it */
    stop: RouteStop;
    isCompleted: boolean;
    /** Its shop has none of the item left to sell */
    soldOut: boolean;
    /** What its icon shows, to tell whether it must be drawn again */
    look: string;
}

/** How {@link syncStopMarkers} draws the stops */
export interface DrawStopsOptions {
    /** Tile the map's coordinates are relative to */
    readonly centerTileX: number;
    readonly centerTileZ: number;
    readonly completedKeys: ReadonlySet<string>;
    /** World the map shows */
    readonly viewWorld: string;
    /** A stop's marker was clicked, or Enter pressed on it */
    readonly onClick: (stop: RouteStop) => void;
    /** Whether a stop's shop has none of its item left to sell (cart/stop-availability.ts) */
    readonly isSoldOut: (stop: RouteStop) => boolean;
}

/** How a stop's icon looks */
interface StopLook {
    readonly stop: RouteStop;
    readonly isCompleted: boolean;
    /** Its shop has none of the item left to sell */
    readonly soldOut: boolean;
    /** Number shown on the marker */
    readonly displayIndex: number;
    /** Whether the map shows the nether */
    readonly viewIsNether: boolean;
}

/**
 * Whether a stop's trade is done
 * @param stop - Route stop
 * @param completedKeys - Keys of the completed trades
 * @returns True when its trade is among them
 */
export function isStopCompleted(stop: RouteStop, completedKeys: ReadonlySet<string>): boolean {
    return Boolean(stop.cartItem && completedKeys.has(getTradeKey(stop.cartItem.trade)));
}

/**
 * The key a stop's marker is kept by: its trade, or a portal's place
 * @param stop - Route stop
 * @returns Its key
 */
function stopKey(stop: RouteStop): string {
    return stop.cartItem ? getTradeKey(stop.cartItem.trade) : `${stop.type}:${String(stop.x)},${String(stop.z)},${stop.world}`;
}

/**
 * Marker icon for one route stop: its number, or a check when done
 * @param look - Stop and how to show it
 * @returns Marker icon
 */
function createStopIcon(look: StopLook): L.DivIcon {
    const { stop, isCompleted, displayIndex, viewIsNether } = look;
    const netherClass = stop.isNether ? ' nav-route-marker--nether' : '';
    const crossWorldClass = stop.isNether === viewIsNether ? '' : ' nav-route-marker--cross-world';
    const completedClass = isCompleted ? ' nav-route-marker--completed' : '';
    const soldOutClass = look.soldOut && !isCompleted ? ' nav-route-marker--sold-out' : '';
    return leaflet().divIcon({
        className: `nav-route-marker${netherClass}${crossWorldClass}${completedClass}${soldOutClass}`,
        html: buildMarkerContent(isCompleted, displayIndex, stop.isNether),
        iconSize: [STOP_MARKER_SIZE, STOP_MARKER_SIZE],
        iconAnchor: [STOP_MARKER_SIZE / 2, STOP_MARKER_SIZE / 2],
    });
}

/**
 * What a stop's icon shows, as one text
 * @param look - Stop and how to show it
 * @returns Its signature
 */
function lookSignature(look: StopLook): string {
    return [look.isCompleted, look.soldOut, look.displayIndex, look.stop.isNether, look.viewIsNether].join('|');
}

/**
 * Put a new stop's marker on the map, with its tooltip and its click and Enter
 * @param map - Navigation map
 * @param latLng - Where it goes
 * @param look - Stop and how to show it
 * @param onClick - The marker was clicked, or Enter pressed on it
 * @returns The marker's entry
 */
function addStopMarker(map: L.Map, latLng: L.LatLngTuple, look: StopLook, onClick: (stop: RouteStop) => void): StopMarker {
    const marker = leaflet().marker(latLng, { icon: createStopIcon(look) });
    const entry: StopMarker = { marker, stop: look.stop, isCompleted: look.isCompleted, soldOut: look.soldOut, look: lookSignature(look) };
    marker.bindTooltip(() => renderToElement(html`${buildStopTooltip(entry.stop, entry.isCompleted, entry.soldOut)}`), { permanent: false, direction: 'top', offset: [0, -STOP_MARKER_SIZE / 2] });
    marker.on('click', () => { onClick(entry.stop); });
    // A stop's marker is focusable: Enter toggles it as a click does (Leaflet only opens popups on it)
    marker.on('keypress', (event: L.LeafletKeyboardEvent) => {
        if (event.originalEvent.key === 'Enter') { onClick(entry.stop); }
    });
    marker.addTo(map);
    return entry;
}

/**
 * Bring a stop's marker up to date: moved, and its icon drawn again only when
 * it shows something else (a DivIcon keeps its element: focus and tooltip stay)
 * @param entry - The marker's entry
 * @param latLng - Where it goes
 * @param look - Stop and how to show it
 */
function updateStopMarker(entry: StopMarker, latLng: L.LatLngTuple, look: StopLook): void {
    entry.stop = look.stop;
    entry.isCompleted = look.isCompleted;
    entry.soldOut = look.soldOut;
    if (!entry.marker.getLatLng().equals(latLng)) { entry.marker.setLatLng(latLng); }
    const signature = lookSignature(look);
    if (signature === entry.look) { return; }
    entry.look = signature;
    entry.marker.setIcon(createStopIcon(look));
}

/**
 * Draw every stop, numbered in route order (a check when done), updating the
 * markers already on the map and removing those of stops no longer on the route
 * @param map - Navigation map
 * @param markers - The markers on the map, by stop key (changed in place)
 * @param stops - Route stops, completed ones included
 * @param options - Map centre, progress, view world and click handler
 * @returns The route line's points (stops not done yet)
 */
export function syncStopMarkers(map: L.Map, markers: Map<string, StopMarker>, stops: readonly RouteStop[], options: DrawStopsOptions): L.LatLngExpression[] {
    const { centerTileX, centerTileZ, completedKeys, viewWorld } = options;
    const routePoints: L.LatLngExpression[] = [];
    const drawn = new Set<string>();
    const viewIsNether = isNether(viewWorld);
    let incompleteIndex = 0;
    for (const stop of stops) {
        const key = stopKey(stop);
        if (drawn.has(key)) { continue; }
        drawn.add(key);
        const viewCoords = toViewCoords(stop.x, stop.z, stop.world, viewWorld);
        const { lat, lng } = toLeafletCoordsRelative(viewCoords.x, viewCoords.z, centerTileX, centerTileZ, TILE_CONFIG.tileSize);
        const isCompleted = isStopCompleted(stop, completedKeys);
        if (!isCompleted) {
            routePoints.push([lat, lng]);
            incompleteIndex++;
        }
        const look = { stop, isCompleted, viewIsNether, soldOut: options.isSoldOut(stop), displayIndex: isCompleted ? 0 : incompleteIndex };
        const entry = markers.get(key);
        if (entry) {
            updateStopMarker(entry, [lat, lng], look);
        } else {
            markers.set(key, addStopMarker(map, [lat, lng], look, options.onClick));
        }
    }
    for (const [key, entry] of markers) {
        if (drawn.has(key)) { continue; }
        entry.marker.remove();
        markers.delete(key);
    }
    return routePoints;
}
