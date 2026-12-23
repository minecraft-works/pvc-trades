/**
 * A near copy with its differences marked (ADR-049 section 17): the viewer's
 * Mark differences paints a stacked photo with each pixel that differs from
 * the others in the stack (the original from a copy; every copy from the
 * original) in the map marker colour. Lazy, with the page.
 *
 * @module map-art/map-art-differences-view
 */

import { MAP_SIZE, mapPictureRgba } from '../contracts/map-colors.js';
import { loadMapPicture } from './map-art-client.js';
import type { GalleryPicture } from './map-art-index.js';
import { photoLayout } from './map-art-stacks.js';
import { differenceMask } from './map-art-twins.js';

/** How bright the pixels that don't differ stay while the differences are marked */
const DIMMED = 0.35;

/**
 * The map marker colour as red, green and blue: a colour token drawn on a canvas reads back as numbers
 * @returns `[r, g, b]`
 */
function markerColour(): readonly [number, number, number] {
    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!probe) { return [255, 0, 255]; }
    probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-map-marker').trim() || '#f0f';
    probe.fillRect(0, 0, 1, 1);
    const [red = 255, green = 0, blue = 255] = probe.getImageData(0, 0, 1, 1).data;
    return [red, green, blue];
}

/**
 * Paint a photo with the pixels that differ from the others marked
 * @param canvas - Its canvas, `width × 128` by `height × 128`
 * @param photos - The photo shown, and the photos it is compared with (those of its shape)
 * @param photos.shown - The photo shown
 * @param photos.others - The others in its stack
 * @param historyUrl - The history Worker
 */
export async function paintDifferences(canvas: HTMLCanvasElement, photos: { readonly shown: GalleryPicture; readonly others: readonly GalleryPicture[] }, historyUrl: string): Promise<void> {
    canvas.dataset['painted'] = 'true';
    const context = canvas.getContext('2d');
    if (!context) { return; }
    context.imageSmoothingEnabled = false;
    const layout = photoLayout(photos.shown);
    const others = photos.others.map(photo => photoLayout(photo)).filter(other => other.width === layout.width && other.height === layout.height);
    const [red, green, blue] = markerColour();
    const half = MAP_SIZE / 2;
    await Promise.all(layout.cells.map(async (cell, index) => {
        const indices = cell && await loadMapPicture(historyUrl, cell.hash);
        if (!cell || !indices) { return; }
        const compared = await Promise.all(others.map(async (other) => { const match = other.cells[index]; return match ? loadMapPicture(historyUrl, match.hash) : undefined; }));
        const mask = differenceMask(indices, compared.filter(found => found !== undefined));
        const rgba = mapPictureRgba(indices);
        // The rest dimmed, so the marks stand out on any picture (blue water too)
        for (const [pixel, marked] of mask.entries()) {
            const at = pixel * 4;
            if (marked) {
                rgba.set([red, green, blue, 255], at);
            } else {
                for (const channel of [0, 1, 2]) { rgba[at + channel] = Math.round((rgba[at + channel] ?? 0) * DIMMED); }
            }
        }
        const tile = await createImageBitmap(new ImageData(rgba, MAP_SIZE, MAP_SIZE));
        context.save();
        context.translate((index % layout.width) * MAP_SIZE + half, Math.floor(index / layout.width) * MAP_SIZE + half);
        context.rotate(cell.rotation * Math.PI / 2);
        context.drawImage(tile, -half, -half);
        context.restore();
        tile.close();
    }));
    canvas.dataset['shown'] = 'true';
}
