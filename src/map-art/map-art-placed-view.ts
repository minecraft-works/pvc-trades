/**
 * Map art pictures drawn on canvases, in the view's photos and on the map: a
 * picture's canvas painted from its colour indices, a wall of maps cell by
 * cell. The Map view's Art layer shows each picture at the search's shops
 * that sell it and where it hangs, as a small thumbnail (ADR-058). Lazy, with
 * the Map Art view.
 *
 * @module map-art/map-art-placed-view
 */

import { render } from 'lit-html';

import { layerSpots } from '../map/map-layers.js';
import type { PlacedMark } from '../map/result-shops.js';
import { createShownCheck, type GallerySearch, type ViewShow } from '../views/gallery-filter.js';
import { pictureTemplate } from './map-art-cards.js';
import { loadMapPicture } from './map-art-client.js';
import { type GalleryPicture, pictureEntry } from './map-art-index.js';
import { paintMapPicture, paintPiece } from './map-art-view.js';

/**
 * Draw a canvas's picture or larger picture
 * @param canvas - A photo's canvas
 * @param pictures - The shown pictures, for a piece's layout
 * @param historyUrl - The history Worker
 */
export function paint(canvas: HTMLCanvasElement, pictures: readonly GalleryPicture[], historyUrl: string): void {
    canvas.dataset['painted'] = 'true';
    const key = canvas.dataset['piece'];
    const piece = key === undefined ? undefined : pictures.find(picture => picture.hash === key)?.piece;
    // Shown: its placeholder stops shimmering and the picture fades in
    if (piece) {
        void paintPiece(canvas, piece, historyUrl).then(() => { canvas.dataset['shown'] = 'true'; });
        return;
    }
    void loadMapPicture(historyUrl, canvas.dataset['hash'] ?? '').then((indices) => {
        if (indices) { paintMapPicture(canvas, indices); } else { canvas.classList.add('map-art-failed'); }
        canvas.dataset['shown'] = 'true';
    });
}

/**
 * Draw a picture on its tile of the map: its thumbnail, painted from its colours
 * @param slot - The tile
 * @param picture - The picture
 * @param historyUrl - The history Worker
 */
export function drawPictureOnMap(slot: HTMLElement, picture: GalleryPicture, historyUrl: string): void {
    render(pictureTemplate(picture, 'placed-marker-thumb'), slot);
    const canvas = slot.querySelector('canvas');
    if (canvas) { paint(canvas, [picture], historyUrl); }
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
