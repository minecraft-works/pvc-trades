/**
 * Map art pictures drawn on canvases, in the view's photos and on the map: a
 * picture's canvas painted from its colour indices, a wall of maps cell by
 * cell. The Map view's Art layer shows each picture at the search's shops
 * that sell it and where it hangs, as a small thumbnail (ADR-058). Lazy, with
 * the Map Art view.
 *
 * @module map-art/map-art-placed-view
 */

import { html } from 'lit-html';

import type { PlacedMark } from '../map/result-shops.js';
import { renderTemplate } from '../rendering/render.js';
import { createShownCheck, type GallerySearch, layerSpots, type ViewShow } from '../views/gallery-filter.js';
import { loadMapPicture } from './map-art-client.js';
import { type GalleryPicture, type MapArtPiece, pictureEntry } from './map-art-index.js';
import { paintMapPicture, paintPiece } from './map-art-view.js';

/** Maximum pixel size of a map marker's art thumbnail canvas (ADR-070) */
const MAP_THUMB_MAX_PX = 64;
/** Class applied to a map art canvas whose picture could not be loaded */
const FAILED_CLASS = 'map-art-failed';

/**
 * Draw a canvas's picture or larger picture
 * @param canvas - A photo's canvas
 * @param pictures - The shown pictures, for a piece's layout
 * @param historyUrl - The history Worker
 * @param signal - Aborts loading and skips painting when the view hides or redraws
 * @returns True once drawn, false if the picture couldn't be loaded or was aborted
 */
export function paint(canvas: HTMLCanvasElement, pictures: readonly GalleryPicture[], historyUrl: string, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) { return Promise.resolve(false); }
    canvas.dataset['painted'] = 'true';
    const key = canvas.dataset['piece'];
    const piece = key === undefined ? undefined : pictures.find(picture => picture.hash === key)?.piece;
    // Shown: its placeholder stops shimmering and the picture fades in. One that failed is left unpainted, so the
    // view tries it again when it shows again (ADR-067 §4): the failure was forgotten
    const shown = (drawn: boolean): boolean => {
        canvas.classList.toggle(FAILED_CLASS, !drawn);
        if (!drawn) { canvas.dataset['painted'] = ''; }
        canvas.dataset['shown'] = 'true';
        return drawn;
    };
    if (piece) {
        return paintPiece(canvas, piece, historyUrl, signal).then((drawn) => {
            if (signal?.aborted) { canvas.dataset['painted'] = ''; return false; }
            return shown(drawn);
        });
    }
    return loadMapPicture(historyUrl, canvas.dataset['hash'] ?? '', signal).then((indices) => {
        if (signal?.aborted) { canvas.dataset['painted'] = ''; return false; }
        if (indices) { paintMapPicture(canvas, indices); }
        return shown(indices !== undefined);
    });
}

/**
 * Compute bounded thumbnail canvas dimensions for a picture on the map (at most
 * `MAP_THUMB_MAX_PX` on the longest side, preserving aspect ratio)
 * @param piece - Optional multi-map piece layout
 * @returns Canvas width, height, and per-cell size in pixels
 */
function mapThumbSize(piece: MapArtPiece | undefined): { readonly width: number; readonly height: number; readonly cell: number } {
    if (!piece) { return { width: MAP_THUMB_MAX_PX, height: MAP_THUMB_MAX_PX, cell: MAP_THUMB_MAX_PX }; }
    const cell = Math.max(1, Math.floor(MAP_THUMB_MAX_PX / Math.max(piece.width, piece.height)));
    return { width: piece.width * cell, height: piece.height * cell, cell };
}

/**
 * Draw a picture on its tile of the map: a bounded thumbnail canvas (≤ 64 px per
 * side) painted from its colours so map markers never hold full-res wall backing stores
 * @param slot - The tile
 * @param picture - The picture
 * @param historyUrl - The history Worker
 */
export function drawPictureOnMap(slot: HTMLElement, picture: GalleryPicture, historyUrl: string): void {
    const piece: MapArtPiece = picture.piece ?? { width: 1, height: 1, cells: [{ hash: picture.hash, rotation: 0 }] };
    const { width, height, cell } = mapThumbSize(piece);
    const label = picture.name || 'Map art';
    renderTemplate(html`<canvas class="placed-marker-thumb" width=${width} height=${height} role="img" aria-label=${label}></canvas>`, slot);
    const canvas = slot.querySelector('canvas');
    if (!canvas) { return; }
    canvas.dataset['painted'] = 'true';
    void paintPiece(canvas, piece, historyUrl, undefined, cell).then((drawn) => {
        if (!drawn) { canvas.classList.add(FAILED_CLASS); }
        canvas.dataset['shown'] = 'true';
    });
}

/**
 * The Map view's Art layer: the pictures the view shows for the search with
 * the same choice, each at the search's shops that sell it, where it hangs,
 * or both, as a small thumbnail painted once the map shows it
 * @param pictures - Every picture, with the sales the search's trades make
 * @param choice - The layer's choice and the search
 * @param choice.show - In shops, Placed or All
 * @param choice.search - The search
 * @param how - The history Worker, and how a picture pressed on the map opens
 * @param how.historyUrl - The history Worker
 * @param how.open - Show a picture in the view, large
 * @returns The marks
 */
export function pictureLayerMarks(
    pictures: readonly GalleryPicture[],
    choice: { readonly show: ViewShow; readonly search: GallerySearch },
    how: { readonly historyUrl: string; readonly open: (picture: GalleryPicture) => void },
): readonly PlacedMark[] {
    const { historyUrl, open } = how;
    const isShown = createShownCheck(choice.show, choice.search);
    return pictures.filter(picture => isShown(pictureEntry(picture))).flatMap((picture) => {
        const item = { key: picture.hash, trades: picture.sales, places: picture.places };
        return layerSpots(item, choice.show).map(spot => ({
            ...spot,
            key: `art:${spot.key}`,
            title: picture.name || 'Map art',
            draw: (slot: HTMLElement) => { drawPictureOnMap(slot, picture, historyUrl); },
            open: () => { open(picture); },
        }));
    });
}
