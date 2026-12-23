/**
 * The dashed line from the navigating player to the next stop (ADR-011,
 * ADR-065 §6): one polyline per navigation map, made when the map first has
 * the player and a next stop, and removed with the map (End route, a new map
 * for another world). It is never made again while the player moves: its
 * start is wherever the player's marker is drawn, moved with the marker in
 * the same frame as it glides (`nav-player-marker.ts`), and its end is the
 * next stop, set again only when that stop changes.
 *
 * @module navigation/nav-next-stop-line
 */

import type * as L from 'leaflet';

import { leaflet } from '../map/leaflet.js';

/** Style of the line from the player to the next stop */
const NEXT_STOP_LINE_STYLE: L.PolylineOptions = { color: '#22c55e', weight: 3, opacity: 0.9, dashArray: '5, 8' };

/** The line and the stop it ends at */
export interface NextStopLine {
    readonly polyline: L.Polyline;
    /** The next stop; undefined while there is none (the route is done): the line draws nothing */
    end: L.LatLng | undefined;
}

/**
 * Aim the line at the next stop, making it on the map the first time
 * @param line - The map's line, if made already
 * @param place - The map, where the player's marker is, and the next stop (undefined: none)
 * @param place.map - Navigation map
 * @param place.from - Where the player's marker is drawn
 * @param place.to - The next stop
 * @returns The map's line
 */
export function aimNextStopLine(line: NextStopLine | undefined, place: { readonly map: L.Map; readonly from: L.LatLng; readonly to: L.LatLng | undefined }): NextStopLine {
    const { map, from, to } = place;
    const points = to ? [from, to] : [];
    if (!line) {
        return { polyline: leaflet().polyline(points, NEXT_STOP_LINE_STYLE).addTo(map), end: to };
    }
    const unchanged = to === undefined ? line.end === undefined : line.end?.equals(to) === true;
    if (!unchanged) {
        line.end = to;
        line.polyline.setLatLngs(points);
    }
    return line;
}

/**
 * Start the line where the player's marker is drawn: called whenever the
 * marker moves, so the line never starts ahead of or behind it
 * @param line - The map's line, if made
 * @param at - The marker's position
 */
export function startNextStopLineAt(line: NextStopLine | undefined, at: L.LatLng): void {
    if (!line?.end) { return; }
    const [start] = line.polyline.getLatLngs();
    // Standing still costs nothing per frame (ADR-065)
    if (start instanceof leaflet().LatLng && start.equals(at)) { return; }
    line.polyline.setLatLngs([at, line.end]);
}
