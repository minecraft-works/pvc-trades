/**
 * Map art pictures in the trade details (ADR-049): the pictures players sent
 * from the game for what a trade gives, drawn from the game's colour indices
 * on canvases. Loaded on demand by the trade details dialog, only for a
 * trade that gives a filled map or a bundle.
 *
 * @module map-art/map-art-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { replaceContent } from '../rendering/render.js';
import type { Trade } from '../types.js';
import { loadMapArtLookup, loadMapPicture } from './map-art-client.js';
import { findMapArt, type MapArtPictures } from './map-art-index.js';
import { MAP_SIZE, mapPictureRgba } from './map-colors.js';

/**
 * Draw a picture on a canvas
 * @param canvas - The canvas, 128 × 128
 * @param indices - The picture's colour indices
 */
export function paintMapPicture(canvas: HTMLCanvasElement, indices: Uint8Array): void {
    canvas.getContext('2d')?.putImageData(new ImageData(mapPictureRgba(indices), MAP_SIZE, MAP_SIZE), 0, 0);
}

/**
 * The pictures' squares: a canvas per picture, an empty square for a bundle's slot nobody sent
 * @param found - The item's pictures
 * @param label - What the pictures show, for screen readers
 * @returns Template
 */
function pictureGrid(found: MapArtPictures, label: string): TemplateResult {
    const columns = found.type === 'FILLED_MAP' ? Math.min(found.pictures.length, 2) : Math.ceil(Math.sqrt(found.pictures.length));
    const squares = found.pictures.map((hash, index) => (hash === undefined
        ? html`<div class="map-art-missing" title="Nobody sent this map yet"></div>`
        : html`<canvas class="map-art-picture" width=${MAP_SIZE} height=${MAP_SIZE} data-hash=${hash}
            role="img" aria-label="${label}, map ${index + 1} of ${found.pictures.length}"></canvas>`));
    return html`<div class="map-art-grid" style="--map-art-columns: ${columns}">${squares}</div>`;
}

/**
 * What the pictures are
 * @param found - The item's pictures
 * @returns The caption
 */
function caption(found: MapArtPictures): TemplateResult | typeof nothing {
    if (found.type !== 'FILLED_MAP') {
        return html`<p class="map-art-caption">The maps in the bundle, in its order: they may hang differently on a wall.</p>`;
    }
    if (found.pictures.length > 1) {
        return html`<p class="map-art-caption">${found.pictures.length} maps were seen under this name: you get one of these.</p>`;
    }
    return nothing;
}

/**
 * Show the pictures of what a trade gives in its slot, when players sent any
 * from the game. The slot stays hidden without them.
 * @param slot - Slot in the dialog content, hidden
 * @param trade - The trade, giving a filled map or a bundle
 * @param historyUrl - Base URL of the history Worker
 */
export async function renderMapArt(slot: HTMLElement, trade: Trade, historyUrl: string): Promise<void> {
    const lookup = await loadMapArtLookup(historyUrl);
    const found = lookup && findMapArt(lookup, trade);
    if (!found || !slot.isConnected) { return; }
    const label = trade.resultItem.name ? `Map art “${trade.resultItem.name}”` : 'Map art';
    replaceContent(slot, html`
        <h3 class="map-art-heading">What it looks like <span class="map-art-source">seen in the game</span></h3>
        ${pictureGrid(found, label)}${caption(found)}
    `);
    slot.hidden = false;
    await Promise.all([...slot.querySelectorAll<HTMLCanvasElement>('canvas[data-hash]')].map(async (canvas) => {
        const indices = await loadMapPicture(historyUrl, canvas.dataset['hash'] ?? '');
        if (indices) { paintMapPicture(canvas, indices); } else { canvas.classList.add('map-art-failed'); }
    }));
}
