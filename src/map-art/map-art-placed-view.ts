/**
 * Map art pictures drawn on canvases, in the view's photos and on the map: a
 * picture's canvas painted from its colour indices, a wall of maps cell by
 * cell. With the view's filter on Placed, the Map view shows each picture
 * where it hangs, as a small thumbnail (ADR-058). Lazy, with the Map Art view.
 *
 * @module map-art/map-art-placed-view
 */

import { render } from 'lit-html';

import type { PlacedMark } from '../map/result-shops.js';
import { createShownCheck, type GallerySearch } from '../views/gallery-filter.js';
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
 * The pictures the view shows on Placed, as the Map view draws them: one mark
 * for each item frame a picture hangs in, its thumbnail painted once the map
 * shows it
 * @param pictures - Every picture, with the sales the search's trades make
 * @param search - The search
 * @param how - The history Worker, and how a picture pressed on the map opens
 * @param how.historyUrl - The history Worker
 * @param how.open - Show a picture in the view, large
 * @returns The marks
 */
export function placedPictureMarks(
    pictures: readonly GalleryPicture[],
    search: GallerySearch,
    how: { readonly historyUrl: string; readonly open: (picture: GalleryPicture) => void },
): readonly PlacedMark[] {
    const { historyUrl, open } = how;
    const isShown = createShownCheck('placed', search);
    return pictures.filter(picture => isShown(pictureEntry(picture))).flatMap(picture => picture.places.map(place => ({
        x: place.x,
        y: place.y,
        z: place.z,
        world: place.world,
        key: `art:${picture.hash}@${String(place.x)},${String(place.y)},${String(place.z)},${place.world}`,
        title: picture.name || 'Map art',
        draw: (slot: HTMLElement) => { drawPictureOnMap(slot, picture, historyUrl); },
        open: () => { open(picture); },
    })));
}
