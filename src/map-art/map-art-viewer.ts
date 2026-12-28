/**
 * The Map Art viewer (ADR-049 section 10): a photo opened from the Map Art
 * page, full screen. The picture as large as it fits on a dark stage, ‹ › and
 * the arrow keys go through the photos shown, and a panel beside it (under it
 * on a phone) says what it is, where it hangs (each place shows on the map)
 * and every trade that sells it with + Cart. A stack of near copies has a bar
 * on the stage: its copies one by one (also ↑ ↓) and Mark differences
 * (ADR-049 section 17). A trusted player's paired
 * browser also gets Fix layout and Remove for a larger picture. Lazy, with the
 * page. It is a history entry (ADR-063): its opener gives it `dismiss`, which
 * its ✕, Escape and backdrop call, and `moved`, told the photo ‹ › show.
 *
 * @module map-art/map-art-viewer
 */

import { html, nothing, type TemplateResult } from 'lit-html';
import { keyed } from 'lit-html/directives/keyed.js';

import { openDialog, setupDialogBackdropClose } from '../dialogs/dialog-utilities.js';
import { isTradable } from '../library.js';
import { cartAddButtonTemplate } from '../rendering/cart-add-button.js';
import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { renderTemplate } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import { type CardActions, pictureRatio, pictureTemplate, pictureTitle } from './map-art-cards.js';
import { downloadPicture } from './map-art-download-view.js';
import { describeDay, describePlace, type GalleryPicture, type MapArtPlace } from './map-art-index.js';
import { describeSales } from './map-art-sales.js';
import { stackOf } from './map-art-stacks.js';
import { listenForZoom, resetZoom, zoomKey } from './map-art-zoom-view.js';

/** What the viewer shows, and how */
export interface ViewerRequest {
    /** The photos shown on the page, in their order: ‹ › go through them */
    readonly pictures: readonly GalleryPicture[];
    /** The one opened */
    readonly index: number;
    /** A stacked photo: the copy shown first (0, the front, when not given) */
    readonly copy?: number;
    readonly actions: CardActions;
    /** Fix layout and Remove are offered (a trusted player's paired browser) */
    readonly arrangeable: boolean;
    /** Draws a canvas's picture; resolves true once drawn, false if it failed */
    readonly paint: (canvas: HTMLCanvasElement) => Promise<boolean>;
    /** Draws a canvas's picture with the pixels that differ from the others in its stack marked */
    readonly paintMarked: (canvas: HTMLCanvasElement, shown: GalleryPicture, others: readonly GalleryPicture[]) => Promise<void>;
    /** The player closes it (its ✕, Escape, the backdrop, or a button that leaves it): ends its history entry, which closes it */
    readonly dismiss: () => void;
    /** ‹ › (or a stack's copy buttons) showed another photo */
    readonly moved: (picture: GalleryPicture) => void;
}

/** The viewer's state while it is open: what it shows, drawn again from it after each change */
interface ViewerState {
    readonly dialog: HTMLDialogElement;
    readonly request: ViewerRequest;
    index: number;
    /** The copy of a stacked photo shown: 0 is the front (the original) */
    copy: number;
    /** The differences within the stack are marked */
    marking: boolean;
    /** The photo's older places show ("Show more"); closed again for the next photo */
    morePlaces: boolean;
}

/** Places shown before "Show more": the newest */
const PLACES_SHOWN = 3;

/** The open viewer */
let state: ViewerState | undefined;

/**
 * A place's row: pin, coordinates and the day it was last seen, a button that shows it on the map
 * @param place - The place
 * @param picture - The picture, drawn on the map, and its title
 * @param picture.picture - The picture
 * @param picture.title - Its title, for the map
 * @param actions - What it does
 * @returns Template
 */
function placeTemplate(place: MapArtPlace, { picture, title }: { readonly picture: GalleryPicture; readonly title: string }, actions: CardActions): TemplateResult {
    const where = describePlace(place);
    const now = Math.floor(Date.now() / 1000);
    return html`<li><button type="button" class="map-art-row-button" title="Show ${where} on the map" @click=${() => { actions.showPlaces([place], title, picture); }}>
        ${icon('pin')}<span class="map-art-row-text">${where}</span>${place.at === undefined ? nothing : html`<span class="map-art-row-aside">seen ${describeDay(place.at, now)}</span>`}
    </button></li>`;
}

/**
 * Where it hangs: the newest item frames, the rest behind "Show more". Without a frame, where a player last saw it
 * @param picture - The picture
 * @param current - The viewer: what the rows do, and whether the older places show
 * @returns Template
 */
function placesTemplate(picture: GalleryPicture, current: ViewerState): TemplateResult {
    const { actions } = current.request;
    const title = pictureTitle(picture);
    const places = picture.places.length > 0 ? picture.places : [picture.seen].filter(place => place !== undefined);
    const heading = picture.places.length > 0 ? 'Seen at' : 'Last seen at';
    if (places.length === 0) {
        return html`<section class="map-art-card-section"><p class="map-art-card-none">Nobody said where it hangs yet.</p></section>`;
    }
    const hidden = places.slice(PLACES_SHOWN);
    const id = `map-art-places-${picture.hash.slice(0, 16)}`;
    const open = current.morePlaces;
    const label = open ? 'Show fewer' : `Show ${String(hidden.length)} more`;
    const toggle = hidden.length === 0 ? nothing : html`
        <ul id=${id} class="map-art-rows" ?hidden=${!open}>${hidden.map(place => placeTemplate(place, { picture, title }, actions))}</ul>
        <button type="button" class="map-art-row-button map-art-more" aria-expanded=${String(open)} aria-controls=${id}
            @click=${() => { current.morePlaces = !open; draw(current); }}>
            ${extraIcon('chevronDown')}<span class="map-art-row-text">${label}</span>
        </button>
    `;
    const all = places.length < 2 ? nothing : html`<button type="button" class="map-art-row-button map-art-all-places" title="Show every place it was seen at on one map"
        @click=${() => { actions.showPlaces(places, title, picture); }}>${icon('globe')}<span class="map-art-row-text">Show all ${places.length} on the map</span></button>`;
    return html`<section class="map-art-card-section">
        <h3 class="map-art-card-heading">${heading}</h3>
        <ul class="map-art-rows">${places.slice(0, PLACES_SHOWN).map(place => placeTemplate(place, { picture, title }, actions))}</ul>
        ${toggle}
        ${all}
    </section>`;
}

/**
 * A trade that sells it: the trade line over its shop (shown on the map), + Cart at the end
 * @param trade - The trade
 * @param current - The viewer: what its buttons do
 * @returns Template
 */
function saleTemplate(trade: Trade, current: ViewerState): TemplateResult {
    const { actions } = current.request;
    const shop = trade.shopName ?? trade.shopOwner ?? 'Shop';
    const inCart = actions.isInCart(trade);
    const line = describeTradeLine(trade);
    const stock = isTradable(trade) ? nothing : html`<span class="map-art-row-aside">out of stock</span>`;
    // The viewer draws again in place: the photo stays painted, the button keeps the focus
    const addButton = cartAddButtonTemplate({
        inCart,
        className: 'map-art-add',
        label: `Add ${line.get} from ${shop} to the cart`,
        add: () => { actions.addToCart(trade); draw(current); },
    });
    return html`<li class="map-art-sale">
        <span class="map-art-sale-line">${tradeLineTemplate(line)}</span>
        <button type="button" class="map-art-row-button map-art-shop" title="Show ${shop} on the map" @click=${() => { actions.showShop(trade); }}>
            ${icon('pin')}<span class="map-art-row-text">${shop}</span>${stock}
        </button>
        ${addButton}
    </li>`;
}

/**
 * What a picture is: its size in maps, when it was sent
 * @param picture - The picture
 * @returns e.g. "2 × 2 maps · sent today"
 */
function describeMeta(picture: GalleryPicture): string {
    const { piece } = picture;
    const now = Math.floor(Date.now() / 1000);
    return [piece ? `${String(piece.width)} \u00D7 ${String(piece.height)} maps` : '', `sent ${describeDay(picture.at, now)}`].filter(Boolean).join(' \u00B7 ');
}

/**
 * Fix layout and Remove, for a larger picture in a trusted player's browser
 * @param picture - The picture
 * @param request - What the viewer shows
 * @returns Template, or nothing
 */
function arrangeTemplate(picture: GalleryPicture, request: ViewerRequest): TemplateResult | typeof nothing {
    if (!picture.piece || !request.arrangeable) { return nothing; }
    const { actions } = request;
    return html`<div class="map-art-card-arrange">
        <button type="button" class="dialog-button" @click=${() => { request.dismiss(); actions.rearrange(picture); }}>Fix layout</button>
        <button type="button" class="dialog-button dialog-button--danger" @click=${(event: Event) => { if (event.currentTarget instanceof HTMLButtonElement) { actions.removePiece(picture, event.currentTarget); } }}>Remove</button>
    </div>`;
}

/**
 * The panel: name, size and day, Fix layout and Remove, where it hangs and who sells it
 * @param picture - The picture
 * @param current - The viewer
 * @returns Template
 */
function infoTemplate(picture: GalleryPicture, current: ViewerState): TemplateResult {
    const { request } = current;
    const { actions } = request;
    const title = pictureTitle(picture);
    const search = actions.salesSearch(picture);
    const all = search ? html`<button type="button" class="map-art-all-trades" title="Show the trades of ${title}" aria-label="${describeSales(search)} of ${title}"
        @click=${() => { actions.showTrades(search); request.dismiss(); }}>${describeSales(search)} \u2192</button>` : nothing;
    const sales = picture.sales.length > 0
        ? html`<section class="map-art-card-section"><h3 class="map-art-card-heading map-art-sales-heading"><span>For sale</span>${all}</h3><ul class="map-art-rows">${picture.sales.map(trade => saleTemplate(trade, current))}</ul></section>`
        : nothing;
    return html`<aside class="map-art-viewer-info" tabindex="-1" autofocus>
        <h2 id="map-art-dialog-title" class="map-art-viewer-title">${pictureTitle(picture)}</h2>
        <p class="map-art-card-meta">${describeMeta(picture)}</p>
        ${arrangeTemplate(picture, request)}
        ${placesTemplate(picture, current)}
        ${sales}
    </aside>`;
}

/**
 * Show another photo: the previous (−1) or next (+1), going round
 * @param current - The viewer's state
 * @param step - −1 or +1
 */
function go(current: ViewerState, step: number): void {
    const count = current.request.pictures.length;
    if (count < 2) { return; }
    current.index = (current.index + step + count) % count;
    current.copy = 0;
    current.marking = false;
    current.morePlaces = false;
    draw(current);
    const picture = current.request.pictures[current.index];
    if (picture) { current.request.moved(picture); }
}

/**
 * The photos of the stack shown: the front one, then its copies
 * @param current - The viewer's state
 * @returns Them; one for a photo alone
 */
function stackShown(current: ViewerState): readonly GalleryPicture[] {
    const front = current.request.pictures[current.index];
    return front ? stackOf(front) : [];
}

/**
 * Show another copy of a stacked photo: the previous (−1) or next (+1), going round
 * @param current - The viewer's state
 * @param step - −1 or +1
 */
function goCopy(current: ViewerState, step: number): void {
    const copies = stackShown(current);
    if (copies.length < 2) { return; }
    current.copy = (current.copy + step + copies.length) % copies.length;
    current.morePlaces = false;
    draw(current);
    const picture = copies[current.copy];
    if (picture) { current.request.moved(picture); }
}

/**
 * A stack's bar on the stage: which copy shows, its ‹ › and Mark differences
 * @param current - The viewer's state
 * @returns Template, or nothing for a photo alone
 */
function copiesTemplate(current: ViewerState): TemplateResult | typeof nothing {
    const count = stackShown(current).length;
    if (count < 2) { return nothing; }
    const which = current.copy === 0 ? `The original, 1 of ${String(count)}` : `Copy ${String(current.copy + 1)} of ${String(count)}`;
    return html`<div class="map-art-viewer-copies" role="group" aria-label="Near copies">
        <button type="button" class="icon-button map-art-copy-step map-art-copy-step--previous" aria-label="Previous copy" title="Previous copy (\u2191)"
            @click=${() => { goCopy(current, -1); }}>${extraIcon('chevronDown')}</button>
        <span class="map-art-copies-count" aria-live="polite">${which}</span>
        <button type="button" class="icon-button map-art-copy-step map-art-copy-step--next" aria-label="Next copy" title="Next copy (\u2193)"
            @click=${() => { goCopy(current, 1); }}>${extraIcon('chevronDown')}</button>
        <button type="button" class="dialog-button map-art-mark" aria-pressed=${String(current.marking)}
            title=${current.copy === 0 ? 'Mark the pixels the copies change' : 'Mark the pixels that differ from the original'}
            @click=${() => { current.marking = !current.marking; draw(current); }}>Mark differences</button>
    </div>`;
}

/**
 * The photo the viewer shows: a stack's front, or the copy chosen
 * @param current - The viewer's state
 * @returns It
 */
function shownPicture(current: ViewerState): GalleryPicture | undefined {
    return stackShown(current)[current.copy] ?? current.request.pictures[current.index];
}

/**
 * The viewer for its photo: the stage's buttons stay as they are from photo
 * to photo (a button pressed keeps the focus); the picture and the panel are
 * new for each photo (a canvas of its own, the panel scrolled to its top)
 * @param picture - The photo shown
 * @param current - The viewer's state
 * @returns Template
 */
function viewerTemplate(picture: GalleryPicture, current: ViewerState): TemplateResult {
    const { request } = current;
    const many = request.pictures.length > 1;
    const close = (): void => { request.dismiss(); };
    // A canvas of its own for each photo, and for its differences marked
    const frameKey = `${picture.hash}:${String(current.marking)}`;
    return html`<div class="map-art-viewer-stage">
            <button type="button" class="icon-button map-art-viewer-close" aria-label="Close" title="Close (Esc)" @click=${close}>${icon('close')}</button>
            <button type="button" class="icon-button map-art-viewer-download" aria-label="Download PNG" title="Download PNG" disabled
                @click=${() => { downloadPicture(current.dialog, picture); }}>${extraIcon('download')}</button>
            ${many ? html`<button type="button" class="icon-button map-art-viewer-step map-art-viewer-step--previous" aria-label="Previous picture" title="Previous (\u2190)" @click=${() => { go(current, -1); }}>${extraIcon('chevronDown')}</button>` : nothing}
            ${keyed(frameKey, html`<div class="map-art-viewer-frame" style="--ratio: ${pictureRatio(picture)}">${pictureTemplate(picture, 'map-art-viewer-picture')}</div>`)}
            ${many ? html`<button type="button" class="icon-button map-art-viewer-step map-art-viewer-step--next" aria-label="Next picture" title="Next (\u2192)" @click=${() => { go(current, 1); }}>${extraIcon('chevronDown')}</button>` : nothing}
            <button type="button" class="map-art-viewer-zoom" title="Back to fitted (0)" aria-label="Zoom: back to fitted" hidden></button>
            ${copiesTemplate(current)}
        </div>
        ${keyed(picture.hash, infoTemplate(picture, current))}`;
}

/**
 * Draw the viewer for its state
 * @param current - The viewer's state
 */
function draw(current: ViewerState): void {
    const { dialog, request } = current;
    const picture = shownPicture(current);
    if (!picture) { return; }
    renderTemplate(viewerTemplate(picture, current), dialog);
    const canvas = dialog.querySelector('canvas.map-art-viewer-picture:not([data-painted])');
    if (!(canvas instanceof HTMLCanvasElement)) { return; }
    // A picture of its own: fitted again
    resetZoom(dialog);
    const download = dialog.querySelector<HTMLButtonElement>('.map-art-viewer-download');
    if (download) { download.disabled = true; }
    const [front, ...copies] = stackShown(current);
    const others = current.copy === 0 ? copies : [front].filter(photo => photo !== undefined);
    const painted = current.marking
        ? request.paintMarked(canvas, picture, others).then(() => !canvas.classList.contains('map-art-failed'))
        : request.paint(canvas);
    void painted.then((drawn) => {
        if (state === current && shownPicture(current)?.hash === picture.hash && download && drawn) { download.disabled = false; }
    });
}

/**
 * What an arrow key steps through in the viewer
 * @param key - The key
 * @returns ← → the photos, ↑ ↓ a stack's copies, each −1 or +1; undefined for another key
 */
function arrowStep(key: string): { readonly copies: boolean; readonly step: number } | undefined {
    const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 } as Readonly<Record<string, number>>)[key];
    return step === undefined ? undefined : { copies: key === 'ArrowUp' || key === 'ArrowDown', step };
}

/**
 * The arrow keys go through the photos while the viewer is open (← →), and
 * through a stack's copies (↑ ↓): pressed in it, or with the focus nowhere (a
 * button that turned off, + Cart once in the cart, gives it up), not in a
 * dialog opened over it (a map's arrow keys)
 * @param event - The key
 */
function onKeyDown(event: KeyboardEvent): void {
    const arrow = arrowStep(event.key);
    if (!state || event.defaultPrevented) { return; }
    const { target } = event;
    if (!(target instanceof Node) || !(target === document.body || state.dialog.contains(target))) { return; }
    // + - 0 zoom the picture
    if (zoomKey(state.dialog, event)) { event.preventDefault(); return; }
    if (!arrow) { return; }
    // Up and down scroll the panel unless the photo is a stack
    if (arrow.copies && stackShown(state).length < 2) { return; }
    event.preventDefault();
    if (arrow.copies) {
        goCopy(state, arrow.step);
        return;
    }
    go(state, arrow.step);
    state.dialog.querySelector<HTMLElement>('.map-art-viewer-info')?.focus();
}

/**
 * Open the viewer on a photo
 * @param request - The photos, the one opened, and what its buttons do
 */
export function openViewer(request: ViewerRequest): void {
    const dialog = document.querySelector<HTMLDialogElement>('#map-art-dialog');
    if (!dialog) { return; }
    if (dialog.dataset['listening'] !== 'true') {
        dialog.dataset['listening'] = 'true';
        document.addEventListener('keydown', onKeyDown);
        listenForZoom(dialog);
        dialog.addEventListener('close', () => { state = undefined; });
        // Escape and the backdrop close it as its ✕ does: its history entry ends
        setupDialogBackdropClose(dialog, () => { state?.request.dismiss(); });
    }
    state = { dialog, request, index: request.index, copy: request.copy ?? 0, marking: false, morePlaces: false };
    draw(state);
    openDialog(dialog);
}

/**
 * Close the viewer, if it is open, without going anywhere in history (its entry ended, or a step leaves it below)
 */
export function closeViewer(): void {
    state?.dialog.close();
}

/**
 * The picture the viewer shows
 * @returns Its hash (a larger picture's key; the copy shown of a stack), or undefined while it is closed
 */
export function viewerPicture(): string | undefined {
    return state ? shownPicture(state)?.hash : undefined;
}
