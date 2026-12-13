/**
 * The arrange dialog (ADR-049): drag maps into a grid to make one larger
 * picture. A map follows the pointer (mouse or touch); drop it on a square to
 * place it (a map there swaps), on the tray to unplace it, on the bin to leave
 * it out. A click turns a placed map, or puts a tray map on the first free
 * square; Delete sends a placed map back. The grid keeps a free row and column
 * around the picture. Position names ("TL", "1_0") lay the maps out to start.
 * Saved with this browser's sync pairing (map-art-arrange-api.ts). Lazy, with
 * the Map Art page.
 *
 * @module map-art/map-art-arrange
 */

import { html, type TemplateResult } from 'lit-html';

import { MAP_SIZE } from '../contracts/map-colors.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { describeOutcome, pieceKey, removePiece, savePiece } from './map-art-arrange-api.js';
import { type Arrangement, commonName, leaveOut, type NamedMap, place, placeFirstFree, type Source, startArrangement, takeOut, toPiece, turn, withMargin } from './map-art-arrange-model.js';
import { loadMapPicture } from './map-art-client.js';
import { paintMapPicture } from './map-art-view.js';

/** What the dialog arranges, and what happens after a save */
export interface ArrangeRequest {
    readonly maps: readonly NamedMap[];
    /** A larger picture being changed: its layout to start from (extra maps in the tray), its name, and its key, replaced on save */
    readonly from?: { readonly arrangement: Arrangement; readonly key: string; readonly name: string } | undefined;
    readonly historyUrl: string;
    /** Called after a save: the page shows the new picture */
    readonly saved: () => void;
}

/** The dialog's state while it is open */
interface ArrangeState {
    readonly dialog: HTMLDialogElement;
    readonly request: ArrangeRequest;
    arrangement: Arrangement;
    name: string;
    saving: boolean;
    /** Each map's colour indices, once loaded */
    readonly pictures: Map<string, Uint8Array>;
}

/** A map being dragged: where from, where the pointer went down, and its floating copy once it moves */
interface Drag {
    readonly source: Source;
    readonly element: HTMLElement;
    readonly pointerId: number;
    readonly startX: number;
    readonly startY: number;
    ghost: HTMLCanvasElement | undefined;
    over: HTMLElement | undefined;
}

/** A drag starts once the pointer moved this far (px): a shorter press is a click */
const DRAG_START_PX = 5;

const QUARTER = 90;

/** The open dialog's state */
let state: ArrangeState | undefined;

/** The drag going on */
let drag: Drag | undefined;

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
 * Change the arrangement (keeping a free ring around the picture) and draw the dialog again
 * @param current - The dialog's state
 * @param change - The new arrangement, from the old one
 */
function update(current: ArrangeState, change: (arrangement: Arrangement) => Arrangement): void {
    current.arrangement = withMargin(change(current.arrangement));
    draw(current);
}

/**
 * Where a draggable element's map comes from
 * @param element - A square or a tray map
 * @returns Its source, or undefined for an empty square
 */
function sourceOf(element: HTMLElement): Source | undefined {
    const { cell, hash } = element.dataset;
    if (cell !== undefined) { return { from: 'cell', index: Number(cell) }; }
    return hash === undefined ? undefined : { from: 'tray', hash };
}

/**
 * Drop a map on a target: a square, the tray or the bin
 * @param current - The dialog's state
 * @param source - The map
 * @param target - Where it was dropped
 */
function drop(current: ArrangeState, source: Source, target: HTMLElement): void {
    const { drop: kind, cell } = target.dataset;
    if (kind === 'cell' && cell !== undefined) { update(current, arrangement => place(arrangement, source, Number(cell))); }
    if (kind === 'tray' && source.from === 'cell') { update(current, arrangement => takeOut(arrangement, source.index)); }
    if (kind === 'bin') { update(current, arrangement => leaveOut(arrangement, source)); }
}

/**
 * What a click (or Enter) does: turn a placed map, or put a tray map on the first free square
 * @param current - The dialog's state
 * @param source - The clicked map
 */
function activate(current: ArrangeState, source: Source): void {
    update(current, arrangement => (source.from === 'cell' ? turn(arrangement, source.index) : placeFirstFree(arrangement, source.hash)));
}

/**
 * End a drag: remove the floating copy and the marks
 */
function endDrag(): void {
    drag?.ghost?.remove();
    drag?.element.classList.remove('is-lifted');
    drag?.over?.classList.remove('is-over');
    drag = undefined;
}

/**
 * Move the floating copy to the pointer and mark the target under it
 * @param event - The pointer's move
 * @param current - The drag
 */
function follow(event: PointerEvent, current: Drag): void {
    const { ghost } = current;
    if (!ghost) { return; }
    ghost.style.translate = `${String(event.clientX - (ghost.offsetWidth / 2))}px ${String(event.clientY - (ghost.offsetHeight / 2))}px`;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-drop]') ?? undefined;
    if (target === current.over) { return; }
    current.over?.classList.remove('is-over');
    target?.classList.add('is-over');
    current.over = target;
}

/**
 * Lift the map: a floating copy of its picture follows the pointer
 * @param current - The drag
 */
function lift(current: Drag): void {
    const canvas = current.element.querySelector('canvas');
    const ghost = document.createElement('canvas');
    ghost.width = MAP_SIZE;
    ghost.height = MAP_SIZE;
    ghost.className = 'map-art-arrange-ghost';
    if (canvas) {
        ghost.getContext('2d')?.drawImage(canvas, 0, 0);
        ghost.style.transform = canvas.style.transform;
    }
    const size = current.element.getBoundingClientRect().width;
    ghost.style.width = `${String(size)}px`;
    ghost.style.height = `${String(size)}px`;
    state?.dialog.append(ghost);
    current.element.classList.add('is-lifted');
    current.ghost = ghost;
}

/**
 * Start a possible drag where the pointer went down on a map
 * @param event - The pointer's press
 */
function onPointerDown(event: PointerEvent): void {
    const element = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drag]') : undefined;
    const source = element ? sourceOf(element) : undefined;
    if (!element || !source || event.button !== 0) { return; }
    endDrag();
    drag = { source, element, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, ghost: undefined, over: undefined };
    element.setPointerCapture(event.pointerId);
}

/**
 * Lift the map once the pointer moved far enough, then follow it
 * @param event - The pointer's move
 */
function onPointerMove(event: PointerEvent): void {
    if (event.pointerId !== drag?.pointerId) { return; }
    if (!drag.ghost && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= DRAG_START_PX) { lift(drag); }
    follow(event, drag);
}

/**
 * Drop the map on the target under the pointer; a press that didn't move is a click
 * @param event - The pointer's release
 */
function onPointerUp(event: PointerEvent): void {
    const current = drag;
    if (event.pointerId !== current?.pointerId || !state) { return; }
    const { source, ghost, over } = current;
    endDrag();
    if (!ghost) {
        activate(state, source);
        return;
    }
    if (over) { drop(state, source, over); }
}

/**
 * The keyboard: Enter or Space acts as a click, Delete sends a placed map back to the tray, Escape stops a drag
 * @param event - The key
 */
function onKeyDown(event: KeyboardEvent): void {
    if (!state) { return; }
    if (event.key === 'Escape' && drag) {
        event.preventDefault();
        event.stopPropagation();
        endDrag();
        return;
    }
    const element = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-drag]') : undefined;
    const source = element ? sourceOf(element) : undefined;
    if (!source) { return; }
    if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activate(state, source);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && source.from === 'cell') {
        event.preventDefault();
        update(state, arrangement => takeOut(arrangement, source.index));
    }
}

/**
 * A square of the grid: empty, or a placed map
 * @param current - The dialog's state
 * @param index - The square
 * @returns Template
 */
function cellTemplate(current: ArrangeState, index: number): TemplateResult {
    const { arrangement } = current;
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
 * @param current - The dialog's state
 * @returns Template
 */
function trayTemplate(current: ArrangeState): TemplateResult {
    const { tray } = current.arrangement;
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
 * Save the larger picture, then close and show it; a changed picture replaces the old one
 * @param current - The dialog's state
 */
async function save(current: ArrangeState): Promise<void> {
    const piece = toPiece(current.arrangement);
    if (!piece || current.saving) { return; }
    current.saving = true;
    draw(current);
    const { request, dialog } = current;
    const name = current.name.trim();
    const outcome = await savePiece(request.historyUrl, { ...piece, name });
    current.saving = false;
    if (outcome !== 'done') {
        draw(current);
        showToast({ message: describeOutcome(outcome), tone: 'alert' });
        return;
    }
    if (request.from && await pieceKey({ ...piece, name }) !== request.from.key) { await removePiece(request.historyUrl, request.from.key); }
    dialog.close();
    request.saved();
    const what = name ? `\u201C${name}\u201D` : 'the larger picture';
    showToast({ message: `Saved ${what}: ${String(piece.width)} \u00D7 ${String(piece.height)} maps` });
}

/**
 * The dialog's content: header, the name, grid and tray, and the footer with Save
 * @param current - The dialog's state
 * @returns Template
 */
function dialogTemplate(current: ArrangeState): TemplateResult {
    const { dialog, arrangement } = current;
    const piece = toPiece(arrangement);
    const close = (): void => { dialog.close(); };
    const count = piece ? `${String(piece.width)} \u00D7 ${String(piece.height)} maps` : 'Place 2 maps or more';
    const rename = (event: Event): void => { if (event.target instanceof HTMLInputElement) { current.name = event.target.value; } };
    return html`<header class="dialog-header">
            <h2 id="map-art-arrange-title" class="dialog-title">Arrange maps<span class="dialog-subtitle">drag them into one picture</span></h2>
            <button type="button" class="dialog-close" aria-label="Close" @click=${close}>${icon('close')}</button>
        </header>
        <div class="dialog-body map-art-arrange-body" tabindex="-1" autofocus>
            <label class="map-art-arrange-name"><span class="dialog-row-meta">Name</span>
                <input class="dialog-input" type="text" maxlength="128" .value=${current.name} @input=${rename}></label>
            <div class="map-art-arrange-grid" style="--map-art-columns: ${arrangement.width}; --map-art-rows: ${arrangement.height}" data-no-tab-swipe>
                ${arrangement.cells.map((_cell, index) => cellTemplate(current, index))}
            </div>
            ${trayTemplate(current)}
        </div>
        <div class="dialog-footer">
            <button type="button" class="dialog-button" @click=${close}>Cancel</button>
            <p class="dialog-summary"><span class="dialog-summary-label">One picture</span><strong class="dialog-summary-total">${count}</strong></p>
            <button type="button" class="dialog-button dialog-button--primary map-art-arrange-save" ?disabled=${!piece || current.saving} @click=${() => { void save(current); }}>${current.saving ? 'Saving\u2026' : 'Save'}</button>
        </div>`;
}

/**
 * Draw the dialog afresh, keeping where its body was scrolled to and the focus on the square or map it was on
 * @param current - The dialog's state
 */
function draw(current: ArrangeState): void {
    const { dialog } = current;
    const focusKey = focusedMap(dialog);
    const scrolled = dialog.querySelector('.dialog-body')?.scrollTop ?? 0;
    replaceContent(dialog, dialogTemplate(current));
    for (const canvas of dialog.querySelectorAll<HTMLCanvasElement>('canvas[data-hash]')) {
        const indices = current.pictures.get(canvas.dataset['hash'] ?? '');
        if (indices) { paintMapPicture(canvas, indices); }
    }
    const body = dialog.querySelector('.dialog-body');
    if (body) { body.scrollTop = scrolled; }
    if (focusKey !== undefined) { dialog.querySelector<HTMLElement>(`[data-drag][data-cell="${focusKey}"], [data-drag][data-hash="${focusKey}"]`)?.focus({ preventScroll: true }); }
}

/**
 * The square or map that has the focus, to give it back after drawing
 * @param dialog - The dialog
 * @returns Its square's index or map's hash
 */
function focusedMap(dialog: HTMLDialogElement): string | undefined {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !dialog.contains(active)) { return undefined; }
    return active.dataset['cell'] ?? active.dataset['hash'];
}

/**
 * The name to start with: a larger picture's own, else the one its maps share
 * @param request - What is arranged
 * @returns The name
 */
function startName(request: ArrangeRequest): string {
    if (request.from?.name) { return request.from.name; }
    return commonName(request.maps);
}

/**
 * Listen for drags and keys on the dialog, once
 * @param dialog - The dialog
 */
function listen(dialog: HTMLDialogElement): void {
    if (dialog.dataset['listening'] === 'true') { return; }
    dialog.dataset['listening'] = 'true';
    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointermove', onPointerMove);
    dialog.addEventListener('pointerup', onPointerUp);
    dialog.addEventListener('pointercancel', endDrag);
    // Before the dialog's own Escape (which closes it), so Escape first stops a drag
    dialog.addEventListener('keydown', onKeyDown, { capture: true });
    dialog.addEventListener('close', () => { endDrag(); state = undefined; });
}

/**
 * Open the arrange dialog for some maps
 * @param request - The maps, a picture being changed, and what to do after a save
 */
export function openArrangeDialog(request: ArrangeRequest): void {
    const dialog = document.querySelector<HTMLDialogElement>('#map-art-arrange-dialog');
    if (!dialog) { return; }
    listen(dialog);
    const current: ArrangeState = {
        dialog,
        request,
        arrangement: request.from ? withMargin(request.from.arrangement) : startArrangement(request.maps),
        name: startName(request),
        saving: false,
        pictures: new Map(),
    };
    state = current;
    draw(current);
    openDialog(dialog);
    void Promise.all(request.maps.map(async ({ hash }) => {
        const indices = await loadMapPicture(request.historyUrl, hash);
        if (indices) { current.pictures.set(hash, indices); }
    })).then(() => { if (state === current) { draw(current); } });
}
