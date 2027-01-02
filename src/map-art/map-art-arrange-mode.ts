/**
 * Arrange mode of the Map Art page (ADR-049): pick pictures and lay their maps
 * out by hand into one larger picture (map-art-arrange.ts), lay out a larger
 * picture again, or take one off the website; sorted by Similar, also move
 * photos between groups (map-art-group-edit.ts). Saved with this browser's sync
 * pairing; only a trusted account may. Lazy, with the page.
 *
 * @module map-art/map-art-arrange-mode
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { MapArtIndex } from '../contracts/map-art-index.js';
import { giveFocusBack } from '../rendering/focus-back.js';
import { showToast } from '../rendering/toast.js';
import { openArrangeDialog } from './map-art-arrange.js';
import { canArrange, describeOutcome, removePiece } from './map-art-arrange-api.js';
import type { Arrangement, NamedMap } from './map-art-arrange-model.js';
import { loadMapArtIndex } from './map-art-client.js';
import type { GalleryPicture } from './map-art-index.js';

/** A remove button waits this long for its second click */
const CONFIRM_MS = 4000;

/** Whether the page is in arrange mode */
let arranging = false;

/** The picked pictures, by hash or piece key */
const selected = new Map<string, GalleryPicture>();

/**
 * Whether the page is in arrange mode
 * @returns True while arranging
 */
export function isArranging(): boolean {
    return arranging;
}

/**
 * The picked pictures
 * @returns Them, in the order picked
 */
export function pickedPictures(): readonly GalleryPicture[] {
    return [...selected.values()];
}

/**
 * Whether a picture is picked
 * @param picture - The picture
 * @returns True when picked
 */
export function isPicked(picture: GalleryPicture): boolean {
    return selected.has(picture.hash);
}

/**
 * Forget the picked pictures: what they were picked for is done (a move, a save)
 */
export function clearSelection(): void {
    selected.clear();
}

/**
 * Keep the picks the photos drawn again still show (a search, new shop
 * data, the view shown again), as those photos; the others are let go
 * @param shown - The photos shown now
 */
export function keepPicked(shown: readonly GalleryPicture[]): void {
    const now = new Map(shown.map(picture => [picture.hash, picture]));
    for (const hash of selected.keys()) {
        const picture = now.get(hash);
        if (picture) { selected.set(hash, picture); } else { selected.delete(hash); }
    }
}

/**
 * The maps of the picked pictures, a larger picture's in its order
 * @param pictures - The picked pictures
 * @returns Their maps' hashes, once each
 */
function mapsOf(pictures: readonly GalleryPicture[]): readonly string[] {
    return [...new Set(pictures.flatMap(picture => (picture.piece ? picture.piece.cells.flatMap(cell => (cell ? [cell.hash] : [])) : [picture.hash])))];
}

/**
 * What the arrange bar says: how many maps are picked
 * @param maps - The picked maps
 * @returns Its text
 */
function describePicked(maps: number): string {
    if (maps === 0) { return 'Pick the maps to put together'; }
    return maps === 1 ? '1 map picked' : `${String(maps)} maps picked`;
}

/**
 * Turn arrange mode on or off
 * @param on - Arranging or not
 * @param redraw - Draws the page for the new state
 */
function setArranging(on: boolean, redraw: () => void): void {
    if (on && !canArrange()) {
        showToast({ message: describeOutcome('not-paired'), tone: 'alert' });
        return;
    }
    arranging = on;
    selected.clear();
    redraw();
}

/**
 * Pick a picture to arrange, or take it off the picked ones
 * @param picture - The picture
 * @param redraw - Draws the page for the new picks
 */
export function toggleSelect(picture: GalleryPicture, redraw: () => void): void {
    if (selected.has(picture.hash)) { selected.delete(picture.hash); } else { selected.set(picture.hash, picture); }
    redraw();
}

/**
 * The maps with their names, from the index's gallery
 * @param index - The loaded index
 * @param hashes - The maps
 * @returns Each map and its name
 */
function namedMaps(index: MapArtIndex | undefined, hashes: readonly string[]): readonly NamedMap[] {
    const names = new Map((index?.gallery ?? []).map(entry => [entry.hash, entry.name]));
    return hashes.map(hash => ({ hash, name: names.get(hash) ?? '' }));
}

/**
 * A larger picture's layout, to correct it
 * @param picture - The larger picture
 * @returns Its arrangement, nothing in the tray
 */
function layoutOf(picture: GalleryPicture & { readonly piece: NonNullable<GalleryPicture['piece']> }): Arrangement {
    const { width, height, cells } = picture.piece;
    return { width, height, cells: cells.map(cell => cell && { hash: cell.hash, rotation: cell.rotation }), tray: [] };
}

/**
 * Open the arrange dialog for some pictures. With one larger picture among
 * them it starts from that picture's layout (the other maps in the tray) and
 * replaces it on save
 * @param pictures - The picked pictures
 * @param historyUrl - The history Worker
 * @param refresh - Draws the page again after a save
 */
async function arrange(pictures: readonly GalleryPicture[], historyUrl: string, refresh: (savedKey?: string) => void): Promise<void> {
    const index = await loadMapArtIndex(historyUrl);
    const maps = namedMaps(index, mapsOf(pictures));
    const larger = pictures.filter(picture => picture.piece);
    const [only] = larger;
    const base = larger.length === 1 && only?.piece ? layoutOf({ ...only, piece: only.piece }) : undefined;
    const placed = new Set(base?.cells.flatMap(cell => (cell ? [cell.hash] : [])));
    const from = base && only
        ? { arrangement: { ...base, tray: maps.map(map => map.hash).filter(hash => !placed.has(hash)) }, key: only.hash, name: only.name }
        : undefined;
    openArrangeDialog({ maps, from, historyUrl, saved: refresh });
}

/**
 * Arrange the picked pictures' maps
 * @param historyUrl - The history Worker
 * @param refresh - Draws the page again after a save
 */
function arrangeSelected(historyUrl: string, refresh: (savedKey?: string) => void): void {
    void arrange([...selected.values()], historyUrl, refresh);
}

/**
 * Lay out a larger picture again
 * @param picture - The larger picture
 * @param historyUrl - The history Worker
 * @param refresh - Draws the page again after a save
 */
export function rearrange(picture: GalleryPicture, historyUrl: string, refresh: (savedKey?: string) => void): void {
    void arrange([picture], historyUrl, refresh);
}

/**
 * Take a larger picture off the website: the first click asks, the second removes it
 * @param picture - The larger picture
 * @param button - Its Remove button
 * @param context - The history Worker, and what draws the page again
 * @param context.historyUrl - The history Worker
 * @param context.refresh - Draws the page again after the removal
 */
export function removeClicked(picture: GalleryPicture, button: HTMLButtonElement, context: { readonly historyUrl: string; readonly refresh: () => void }): void {
    if (button.dataset['confirm'] !== 'true') {
        button.dataset['confirm'] = 'true';
        button.textContent = 'Remove? Click again';
        setTimeout(() => { button.dataset['confirm'] = 'false'; button.textContent = 'Remove'; }, CONFIRM_MS);
        return;
    }
    button.disabled = true;
    void removePiece(context.historyUrl, picture.hash).then((outcome) => {
        if (outcome !== 'done') {
            button.disabled = false;
            showToast({ message: describeOutcome(outcome), tone: 'alert' });
            return;
        }
        showToast({ message: `Took \u201C${picture.name || 'the larger picture'}\u201D off the website. Its maps stay.` });
        context.refresh();
    });
}

/**
 * The bar's Arrange switch
 * @param redraw - Draws the page for the new state
 * @returns Template
 */
export function arrangeToggleTemplate(redraw: () => void): TemplateResult {
    return html`<button type="button" class="dialog-button map-art-arrange-toggle" aria-pressed=${String(arranging)}
        title="Put maps together into one larger picture, or fix or remove one" @click=${() => { setArranging(!arranging, redraw); }}>Arrange</button>`;
}

/**
 * The bottom bar while arranging: how many maps are picked, Done and Arrange…
 * @param redraw - Draws the page for the new state
 * @param historyUrl - The history Worker
 * @param refresh - Draws the page again after a save
 * @param groups - Grouped by colour: the group buttons
 * @returns Template
 */
export function arrangeBarTemplate(redraw: () => void, historyUrl: string, refresh: (savedKey?: string) => void, groups?: TemplateResult): TemplateResult {
    const maps = mapsOf([...selected.values()]).length;
    const done = (event: Event): void => {
        const page = event.currentTarget instanceof HTMLElement ? event.currentTarget.closest('.map-art-page') : undefined;
        setArranging(false, redraw);
        // The bar goes with arrange mode: the focus goes back to the switch that turned it on
        const toggle = page?.querySelector<HTMLElement>('.map-art-arrange-toggle');
        if (toggle) { giveFocusBack(toggle); }
    };
    return html`<footer class="map-art-arrange-bar" data-bottom-bar ?hidden=${!arranging}>
        <span class="map-art-arrange-count">${describePicked(maps)}</span>
        ${groups ?? nothing}
        <button type="button" class="dialog-button" @click=${done}>Done</button>
        <button type="button" class="dialog-button dialog-button--primary map-art-arrange-go" ?disabled=${maps < 2} @click=${() => { arrangeSelected(historyUrl, refresh); }}>Arrange\u2026</button>
    </footer>`;
}
