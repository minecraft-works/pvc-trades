/**
 * Pure 8:1 Overworld ↔ Nether camera conversion for Double map view.
 * Overworld coordinates are 8× Nether coordinates; a matching visual scale
 * is 3 Leaflet zoom levels higher in the Nether (log2(8) = 3).
 *
 * @module map/dual-map-sync
 */

import { WORLDS } from '../constants/game.js';
import { isNether } from './worlds.js';

/** Camera centre in Minecraft block coordinates and Leaflet zoom */
export interface CameraLook {
    readonly x: number;
    readonly z: number;
    readonly zoom: number;
}

/** Allowed zoom range of a Leaflet map */
export interface ZoomRange {
    readonly min: number;
    readonly max: number;
}

/** Zoom offset matching the 8:1 Overworld-to-Nether block scale (log2(8) = 3) */
const NETHER_ZOOM_OFFSET = Math.log2(WORLDS.NETHER_RATIO);

/**
 * Convert Minecraft block coordinates `(x, z)` between Overworld and Nether (8:1 ratio).
 * @param x - Source block X
 * @param z - Source block Z
 * @param fromWorld - Source world id
 * @param toWorld - Target world id
 * @returns Matching `{ x, z }` in `toWorld`
 */
export function mapCoordsAcrossWorlds(
    x: number,
    z: number,
    fromWorld: string,
    toWorld: string,
): { readonly x: number; readonly z: number } {
    const fromNether = isNether(fromWorld);
    const toNether = isNether(toWorld);
    if (fromNether && !toNether) {
        return { x: x * WORLDS.NETHER_RATIO, z: z * WORLDS.NETHER_RATIO };
    }
    if (!fromNether && toNether) {
        return { x: x / WORLDS.NETHER_RATIO, z: z / WORLDS.NETHER_RATIO };
    }
    return { x, z };
}

/**
 * Convert a camera centre and zoom from one world to another, clamping the
 * resulting zoom to the target map's allowed range.
 * @param look - Source world's centre in blocks and Leaflet zoom
 * @param fromWorld - Source world id
 * @param toWorld - Target world id
 * @param targetZoom - Target map's `[min, max]` zoom bounds
 * @returns Matching centre and clamped zoom in `toWorld`
 */
export function syncCameraAcrossWorlds(
    look: CameraLook,
    fromWorld: string,
    toWorld: string,
    targetZoom: ZoomRange,
): CameraLook {
    const { x, z } = mapCoordsAcrossWorlds(look.x, look.z, fromWorld, toWorld);
    const fromNether = isNether(fromWorld);
    const toNether = isNether(toWorld);
    let { zoom } = look;
    if (fromNether && !toNether) {
        zoom -= NETHER_ZOOM_OFFSET;
    } else if (!fromNether && toNether) {
        zoom += NETHER_ZOOM_OFFSET;
    }
    return {
        x,
        z,
        zoom: Math.min(targetZoom.max, Math.max(targetZoom.min, zoom)),
    };
}
