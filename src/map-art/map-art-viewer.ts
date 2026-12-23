/**
 * The Map Art viewer (ADR-049 section 10): a photo opened from the Map Art
 * page, full screen. The picture as large as it fits on a dark stage, ‹ › and
 * the arrow keys go through the photos shown, and a panel beside it (under it
 * on a phone) says what it is, where it hangs (each place shows on the map)
 * and every trade that sells it with + Cart. A trusted player's paired
 * browser also gets Fix layout and Remove for a larger picture. Lazy, with the
 * page. It is a history entry (ADR-063): its opener gives it `dismiss`, which
 * its ✕, Escape and backdrop call, and `moved`, told the photo ‹ › show.
 *
 * @module map-art/map-art-viewer
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { openDialog, setupDialogBackdropClose } from '../dialogs/dialog-utilities.js';
import { isTradable } from '../library.js';
import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { replaceContent } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import { type CardActions, pictureRatio, pictureTemplate, pictureTitle } from './map-art-cards.js';
import { describeDay, describePlace, type GalleryPicture, type MapArtPlace } from './map-art-index.js';
import { describeSales } from './map-art-sales.js';

/** What the viewer shows, and how */
export interface ViewerRequest {
    /** The photos shown on the page, in their order: ‹ › go through them */
    readonly pictures: readonly GalleryPicture[];
    /** The one opened */
    readonly index: number;
    readonly actions: CardActions;
    /** Fix layout and Remove are offered (a trusted player's paired browser) */
    readonly arrangeable: boolean;
    /** Draws a canvas's picture */
    readonly paint: (canvas: HTMLCanvasElement) => void;
    /** The player closes it (its ✕, Escape, the backdrop, or a button that leaves it): ends its history entry, which closes it */
    readonly dismiss: () => void;
    /** ‹ › showed another photo */
    readonly moved: (picture: GalleryPicture) => void;
}

/** The viewer's state while it is open */
interface ViewerState {
    readonly dialog: HTMLDialogElement;
    readonly request: ViewerRequest;
    index: number;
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
 * Show or hide the older places
 * @param button - The "Show more" button
 */
function togglePlaces(button: HTMLButtonElement): void {
    const more = document.querySelector<HTMLElement>(`#${button.getAttribute('aria-controls') ?? ''}`);
    if (!more) { return; }
    more.hidden = !more.hidden;
    button.setAttribute('aria-expanded', String(!more.hidden));
    const label = button.querySelector('.map-art-row-text');
    if (label) { label.textContent = more.hidden ? button.dataset['more'] ?? '' : 'Show fewer'; }
}

/**
 * Where it hangs: the newest item frames, the rest behind "Show more". Without a frame, where a player last saw it
 * @param picture - The picture
 * @param actions - What the rows do
 * @returns Template
 */
function placesTemplate(picture: GalleryPicture, actions: CardActions): TemplateResult {
    const title = pictureTitle(picture);
    const places = picture.places.length > 0 ? picture.places : [picture.seen].filter(place => place !== undefined);
    const heading = picture.places.length > 0 ? 'Seen at' : 'Last seen at';
    if (places.length === 0) {
        return html`<section class="map-art-card-section"><p class="map-art-card-none">Nobody said where it hangs yet.</p></section>`;
    }
    const hidden = places.slice(PLACES_SHOWN);
    const id = `map-art-places-${picture.hash.slice(0, 16)}`;
    const more = `Show ${String(hidden.length)} more`;
    const toggle = hidden.length === 0 ? nothing : html`
        <ul id=${id} class="map-art-rows" hidden>${hidden.map(place => placeTemplate(place, { picture, title }, actions))}</ul>
        <button type="button" class="map-art-row-button map-art-more" aria-expanded="false" aria-controls=${id} data-more=${more}
            @click=${(event: Event) => { if (event.currentTarget instanceof HTMLButtonElement) { togglePlaces(event.currentTarget); } }}>
            ${extraIcon('chevronDown')}<span class="map-art-row-text">${more}</span>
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
 * @param actions - What its buttons do
 * @returns Template
 */
function saleTemplate(trade: Trade, actions: CardActions): TemplateResult {
    const shop = trade.shopName ?? trade.shopOwner ?? 'Shop';
    const inCart = actions.isInCart(trade);
    const line = describeTradeLine(trade);
    const stock = isTradable(trade) ? nothing : html`<span class="map-art-row-aside">out of stock</span>`;
    const add = (event: Event): void => {
        if (!(event.currentTarget instanceof HTMLButtonElement)) { return; }
        actions.addToCart(trade);
        event.currentTarget.textContent = '\u2713 In cart';
        event.currentTarget.disabled = true;
    };
    return html`<li class="map-art-sale">
        <span class="map-art-sale-line">${tradeLineTemplate(line)}</span>
        <button type="button" class="map-art-row-button map-art-shop" title="Show ${shop} on the map" @click=${() => { actions.showShop(trade); }}>
            ${icon('pin')}<span class="map-art-row-text">${shop}</span>${stock}
        </button>
        <button type="button" class="dialog-button map-art-add" ?disabled=${inCart} aria-label="Add ${line.get} from ${shop} to the cart" @click=${add}>${inCart ? '\u2713 In cart' : '+ Cart'}</button>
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
 * @param request - What the viewer shows
 * @returns Template
 */
function infoTemplate(picture: GalleryPicture, request: ViewerRequest): TemplateResult {
    const { actions } = request;
    const title = pictureTitle(picture);
    const search = actions.salesSearch(picture);
    const all = search ? html`<button type="button" class="map-art-all-trades" title="Show the trades of ${title}" aria-label="${describeSales(search)} of ${title}"
        @click=${() => { closeViewer(); actions.showTrades(search); }}>${describeSales(search)} \u2192</button>` : nothing;
    const sales = picture.sales.length > 0
        ? html`<section class="map-art-card-section"><h3 class="map-art-card-heading map-art-sales-heading"><span>For sale</span>${all}</h3><ul class="map-art-rows">${picture.sales.map(trade => saleTemplate(trade, actions))}</ul></section>`
        : nothing;
    return html`<aside class="map-art-viewer-info" tabindex="-1" autofocus>
        <h2 id="map-art-dialog-title" class="map-art-viewer-title">${pictureTitle(picture)}</h2>
        <p class="map-art-card-meta">${describeMeta(picture)}</p>
        ${arrangeTemplate(picture, request)}
        ${placesTemplate(picture, actions)}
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
    draw(current);
    const picture = current.request.pictures[current.index];
    if (picture) { current.request.moved(picture); }
}

/**
 * Draw the viewer for its photo
 * @param current - The viewer's state
 */
function draw(current: ViewerState): void {
    const { dialog, request, index } = current;
    const picture = request.pictures[index];
    if (!picture) { return; }
    const many = request.pictures.length > 1;
    const close = (): void => { request.dismiss(); };
    replaceContent(dialog, html`<div class="map-art-viewer-stage">
            <button type="button" class="icon-button map-art-viewer-close" aria-label="Close" title="Close (Esc)" @click=${close}>${icon('close')}</button>
            ${many ? html`<button type="button" class="icon-button map-art-viewer-step map-art-viewer-step--previous" aria-label="Previous picture" title="Previous (\u2190)" @click=${() => { go(current, -1); }}>${extraIcon('chevronDown')}</button>` : nothing}
            <div class="map-art-viewer-frame" style="--ratio: ${pictureRatio(picture)}">${pictureTemplate(picture, 'map-art-viewer-picture')}</div>
            ${many ? html`<button type="button" class="icon-button map-art-viewer-step map-art-viewer-step--next" aria-label="Next picture" title="Next (\u2192)" @click=${() => { go(current, 1); }}>${extraIcon('chevronDown')}</button>` : nothing}
        </div>
        ${infoTemplate(picture, request)}`);
    const canvas = dialog.querySelector('canvas.map-art-viewer-picture');
    if (canvas instanceof HTMLCanvasElement) { request.paint(canvas); }
}

/**
 * The arrow keys go through the photos
 * @param event - The key
 */
function onKeyDown(event: KeyboardEvent): void {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!state || step === undefined) { return; }
    event.preventDefault();
    go(state, step);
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
        dialog.addEventListener('keydown', onKeyDown);
        dialog.addEventListener('close', () => { state = undefined; });
        // Escape and the backdrop close it as its ✕ does: its history entry ends
        setupDialogBackdropClose(dialog, () => { state?.request.dismiss(); });
    }
    state = { dialog, request, index: request.index };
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
 * @returns Its hash (a larger picture's key), or undefined while it is closed
 */
export function viewerPicture(): string | undefined {
    return state ? state.request.pictures[state.index]?.hash : undefined;
}
