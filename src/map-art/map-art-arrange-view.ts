/**
 * The arrange dialog's content (ADR-049), drawn with lit: the name, the grid
 * of squares (empty, or a placed map turned as it hangs), the tray of maps not
 * placed yet, the bin, and the footer with Save. The squares and maps carry
 * what the dialog's drags and keys read (map-art-arrange.ts): `data-drag` on
 * what can be moved, `data-drop` on where it can go, `data-cell` (a square's
 * index) and `data-hash` (a tray map's picture).
 *
 * @module map-art/map-art-arrange-view
 */

import { html, type TemplateResult } from 'lit-html';

import { MAP_SIZE } from '../contracts/map-colors.js';
import { icon } from '../rendering/icons.js';
import { type Arrangement, toPiece } from './map-art-arrange-model.js';

/** Degrees in a quarter turn */
const QUARTER = 90;

/** What the dialog shows and what its controls do */
export interface ArrangeView {
    readonly arrangement: Arrangement;
    readonly name: string;
    readonly saving: boolean;
    readonly rename: (name: string) => void;
    readonly close: () => void;
    readonly save: () => void;
}

/**
 * A map's canvas, turned as it hangs
 * @param hash - Its picture
 * @param rotation - Quarter turns clockwise
 * @returns Template
 */
function mapCanvas(hash: string, rotation: number): TemplateResult {
    return html`<canvas class="map-art-arrange-canvas" width=${MAP_SIZE} height=${MAP_SIZE} data-hash=${hash}
        style="transform: rotate(${rotation * QUARTER}deg)" aria-hidden="true"></canvas>`;
}

/**
 * A square of the grid: empty, or a placed map
 * @param arrangement - The grid
 * @param index - The square
 * @returns Template
 */
function cellTemplate(arrangement: Arrangement, index: number): TemplateResult {
    const cell = arrangement.cells[index];
    const where = `column ${String((index % arrangement.width) + 1)}, row ${String(Math.floor(index / arrangement.width) + 1)}`;
    if (!cell) {
        return html`<div class="map-art-arrange-cell" data-drop="cell" data-cell=${index} role="img" aria-label="Empty square, ${where}"></div>`;
    }
    const turned = cell.rotation ? `, turned ${String(cell.rotation * QUARTER)}°` : '';
    return html`<button type="button" class="map-art-arrange-cell map-art-arrange-cell--map" data-drop="cell" data-cell=${index} data-drag
        aria-label="Map at ${where}${turned}. Drag it to move; click to turn; Delete to take it out">${mapCanvas(cell.hash, cell.rotation)}</button>`;
}

/**
 * The maps not placed yet (drop a placed map here to unplace it), and the bin (drop a map there to leave it out)
 * @param arrangement - The grid and tray
 * @returns Template
 */
function trayTemplate(arrangement: Arrangement): TemplateResult {
    const { tray } = arrangement;
    const maps = tray.map((hash, order) => html`<button type="button" class="map-art-arrange-map" data-drag data-hash=${hash}
        aria-label="Map ${String(order + 1)} not placed. Drag it onto the grid; click to put it on the first free square">${mapCanvas(hash, 0)}</button>`);
    return html`<div class="map-art-arrange-dock">
        <section class="map-art-arrange-tray" data-drop="tray" aria-label="Maps not placed">
            <h3 class="map-art-card-heading">Not placed</h3>
            ${tray.length === 0 ? html`<p class="map-art-card-none">Every map is in the picture.</p>` : html`<div class="map-art-arrange-maps">${maps}</div>`}
        </section>
        <div class="map-art-arrange-bin" data-drop="bin" title="Drop a map here to leave it out">${icon('trash')}<span>Leave out</span></div>
    </div>`;
}

/**
 * The dialog's content: header, the name, grid and tray, and the footer with Save
 * @param view - What it shows and does
 * @returns Template
 */
export function arrangeTemplate(view: ArrangeView): TemplateResult {
    const { arrangement, close } = view;
    const piece = toPiece(arrangement);
    const count = piece ? `${String(piece.width)} \u00D7 ${String(piece.height)} maps` : 'Place 2 maps or more';
    const rename = (event: Event): void => { if (event.target instanceof HTMLInputElement) { view.rename(event.target.value); } };
    return html`<header class="dialog-header">
            <h2 id="map-art-arrange-title" class="dialog-title">Arrange maps<span class="dialog-subtitle">drag them into one picture</span></h2>
            <button type="button" class="dialog-close" aria-label="Close" @click=${close}>${icon('close')}</button>
        </header>
        <div class="dialog-body map-art-arrange-body" tabindex="-1" autofocus>
            <label class="map-art-arrange-name"><span class="dialog-row-meta">Name</span>
                <input class="dialog-input" type="text" maxlength="128" .value=${view.name} @input=${rename}></label>
            <div class="map-art-arrange-grid" style="--map-art-columns: ${arrangement.width}; --map-art-rows: ${arrangement.height}" data-no-tab-swipe>
                ${arrangement.cells.map((_cell, index) => cellTemplate(arrangement, index))}
            </div>
            ${trayTemplate(arrangement)}
        </div>
        <div class="dialog-footer">
            <button type="button" class="dialog-button" @click=${close}>Cancel</button>
            <p class="dialog-summary"><span class="dialog-summary-label">One picture</span><strong class="dialog-summary-total">${count}</strong></p>
            <button type="button" class="dialog-button dialog-button--primary map-art-arrange-save" ?disabled=${!piece || view.saving} @click=${() => { view.save(); }}>${view.saving ? 'Saving\u2026' : 'Save'}</button>
        </div>`;
}
