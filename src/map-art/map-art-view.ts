/**
 * Map art pictures in the trade details (ADR-049): the pictures players sent
 * from the game for what a trade gives, drawn from the game's colour indices
 * on canvases. Loaded on demand by the trade details dialog, only for a
 * trade that gives a filled map or a bundle.
 *
 * @module map-art/map-art-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { MAP_SIZE, mapPictureRgba } from '../contracts/map-colors.js';
import { replaceContent } from '../rendering/render.js';
import type { Trade } from '../types.js';
import { loadMapArtIndex, loadMapArtLookup, loadMapPicture } from './map-art-client.js';
import { findMapArt, findPiece, type MapArtPictures, type MapArtPiece } from './map-art-index.js';

/**
 * Draw a picture on a canvas
 * @param canvas - The canvas, 128 × 128
 * @param indices - The picture's colour indices
 */
export function paintMapPicture(canvas: HTMLCanvasElement, indices: Uint8Array): void {
    canvas.getContext('2d')?.putImageData(new ImageData(mapPictureRgba(indices), MAP_SIZE, MAP_SIZE), 0, 0);
}

/** Maximum map tiles of one larger picture fetched and decoded at the same time */
const PIECE_CONCURRENCY = 4;

/**
 * Draw a larger picture: each map in its place on the wall, turned as in its frame
 * @param canvas - The canvas, `width × cellSize` by `height × cellSize`
 * @param piece - Its layout
 * @param historyUrl - The history Worker
 * @param signal - Stops remaining tiles when the view hides or redraws
 * @param cellSize - Pixel size of each map cell on the canvas (defaults to {@link MAP_SIZE})
 * @returns True if at least one map tile was drawn
 */
export async function paintPiece(canvas: HTMLCanvasElement, piece: MapArtPiece, historyUrl: string, signal?: AbortSignal, cellSize = MAP_SIZE): Promise<boolean> {
    const context = canvas.getContext('2d');
    if (!context || signal?.aborted) { return false; }
    context.imageSmoothingEnabled = false;
    const half = cellSize / 2;
    let drawn = false;
    let cursor = 0;
    const worker = async (): Promise<void> => {
        while (cursor < piece.cells.length) {
            if (signal?.aborted) { return; }
            const index = cursor++;
            const cell = piece.cells[index];
            const indices = cell && await loadMapPicture(historyUrl, cell.hash, signal);
            if (!cell || !indices || signal?.aborted) { continue; }
            const tile = await createImageBitmap(new ImageData(mapPictureRgba(indices), MAP_SIZE, MAP_SIZE));
            if (signal?.aborted) { tile.close(); return; }
            context.save();
            context.translate((index % piece.width) * cellSize + half, Math.floor(index / piece.width) * cellSize + half);
            context.rotate(cell.rotation * Math.PI / 2);
            context.drawImage(tile, -half, -half, cellSize, cellSize);
            context.restore();
            // Drawn: free its memory now rather than when it is collected (a large gallery has many)
            tile.close();
            drawn = true;
        }
    };
    const workers = Math.min(PIECE_CONCURRENCY, piece.cells.length);
    await Promise.all(Array.from({ length: workers }, () => worker()));
    return drawn;
}

/**
 * A canvas for a larger picture, drawn by {@link paintPiece}
 * @param picture - The piece
 * @param className - Its class
 * @param label - What it shows, for screen readers
 * @returns Template
 */
export function pieceCanvas(picture: Readonly<{ hash: string; piece: MapArtPiece }>, className: string, label: string): TemplateResult {
    const { width, height } = picture.piece;
    return html`<canvas class=${className} width=${width * MAP_SIZE} height=${height * MAP_SIZE} data-piece=${picture.hash}
        role="img" aria-label="${label}, ${width} × ${height} maps"></canvas>`;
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
    if (found.byName) {
        return html`<p class="map-art-caption">Map art of this name hangs near the shop: likely what the bundle holds.</p>`;
    }
    if (found.type !== 'FILLED_MAP' && found.pictures.every(hash => hash === undefined)) {
        return html`<p class="map-art-caption">The bundle holds ${found.pictures.length} maps; nobody sent their pictures yet.</p>`;
    }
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
    const [lookup, index] = await Promise.all([loadMapArtLookup(historyUrl), loadMapArtIndex(historyUrl)]);
    const found = lookup && findMapArt(lookup, trade);
    if (!found || !slot.isConnected) { return; }
    const label = trade.resultItem.name ? `Map art “${trade.resultItem.name}”` : 'Map art';
    const piece = index && findPiece(index, found.pictures);
    const whole = piece
        ? html`<h3 class="map-art-heading">Part of a larger picture <span class="map-art-source">${piece.piece.width} × ${piece.piece.height} maps on a wall</span></h3>
            <div class="map-art-whole">${pieceCanvas(piece, 'map-art-piece', piece.name || label)}</div>`
        : nothing;
    replaceContent(slot, html`
        <h3 class="map-art-heading">What it looks like <span class="map-art-source">seen in the game</span></h3>
        ${pictureGrid(found, label)}${caption(found)}${whole}
    `);
    slot.hidden = false;
    const wholeCanvas = slot.querySelector<HTMLCanvasElement>('canvas[data-piece]');
    await Promise.all([
        ...[...slot.querySelectorAll<HTMLCanvasElement>('canvas[data-hash]')].map(async (canvas) => {
            const indices = await loadMapPicture(historyUrl, canvas.dataset['hash'] ?? '');
            if (indices) { paintMapPicture(canvas, indices); } else { canvas.classList.add('map-art-failed'); }
        }),
        ...(piece && wholeCanvas ? [paintPiece(wholeCanvas, piece.piece, historyUrl)] : []),
    ]);
}
