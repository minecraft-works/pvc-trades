/**
 * The cards of the Map Art page (ADR-049 section 10): a picture or larger
 * picture large, its name, where it hangs (each place shows on the map) and
 * every trade that sells it, with its shop and + Cart. Lazy, with the page.
 *
 * @module map-art/map-art-cards
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { isTradable } from '../library.js';
import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import { describeDay, describePlace, type GalleryPicture, type MapArtPlace } from './map-art-index.js';
import { pieceCanvas } from './map-art-view.js';
import { MAP_SIZE } from './map-colors.js';

/** What a card's buttons do */
export interface CardActions {
    /** Show a place on the map, titled with the picture's name */
    readonly showPlace: (place: MapArtPlace, title: string) => void;
    /** Show a trade's shop on the map */
    readonly showShop: (trade: Trade) => void;
    /** Put a trade in the cart */
    readonly addToCart: (trade: Trade, button: HTMLButtonElement) => void;
    /** Whether a trade is in the cart */
    readonly isInCart: (trade: Trade) => boolean;
    /** Show a small card's details in a dialog over the page, so the grid stays as it is */
    readonly openDetails: (picture: GalleryPicture) => void;
    /** Arrange mode: add a picture to the maps to arrange, or take it off */
    readonly toggleSelect: (picture: GalleryPicture, button: HTMLButtonElement) => void;
    /** Arrange mode: lay out a larger picture again */
    readonly rearrange: (picture: GalleryPicture) => void;
    /** Arrange mode: take a larger picture off the website (its button asks once more first) */
    readonly removePiece: (picture: GalleryPicture, button: HTMLButtonElement) => void;
}

/** A card's picture and what it is drawn from */
interface CardContext {
    readonly actions: CardActions;
    /** Current time (unix seconds) */
    readonly now: number;
}

/**
 * A picture's name, or what it is without one
 * @param picture - The picture
 * @returns Its title
 */
function pictureTitle(picture: GalleryPicture): string {
    return picture.name || 'Unnamed map';
}

/**
 * The picture, large: a map, or the maps of a wall in their places
 * @param picture - The picture
 * @param title - Its title
 * @returns Template
 */
function pictureTemplate(picture: GalleryPicture, title: string): TemplateResult {
    const { piece } = picture;
    return piece
        ? pieceCanvas({ hash: picture.hash, piece }, 'map-art-thumb', title)
        : html`<canvas class="map-art-thumb" width=${MAP_SIZE} height=${MAP_SIZE} data-hash=${picture.hash} role="img" aria-label=${title}></canvas>`;
}

/** Places a card shows before "Show more": the newest */
const PLACES_SHOWN = 3;

/**
 * A place's row: pin, coordinates and the day it was last seen, a button that shows it on the map
 * @param place - The place
 * @param title - The picture's title, for the map
 * @param context - Its actions and the time
 * @returns Template
 */
function placeTemplate(place: MapArtPlace, title: string, context: CardContext): TemplateResult {
    const where = describePlace(place);
    return html`<li><button type="button" class="map-art-row-button" title="Show ${where} on the map" @click=${() => { context.actions.showPlace(place, title); }}>
        ${icon('pin')}<span class="map-art-row-text">${where}</span>${place.at === undefined ? nothing : html`<span class="map-art-row-aside">seen ${describeDay(place.at, context.now)}</span>`}
    </button></li>`;
}

/**
 * Show or hide a card's older places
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
 * Where it hangs: the newest item frames, the rest behind "Show more"; each a
 * button that shows it on the map. Without a frame, where a player last saw it
 * @param picture - The picture
 * @param context - Its actions and the time
 * @returns Template
 */
function placesTemplate(picture: GalleryPicture, context: CardContext): TemplateResult {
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
        <ul id=${id} class="map-art-rows" hidden>${hidden.map(place => placeTemplate(place, title, context))}</ul>
        <button type="button" class="map-art-row-button map-art-more" aria-expanded="false" aria-controls=${id} data-more=${more}
            @click=${(event: Event) => { if (event.currentTarget instanceof HTMLButtonElement) { togglePlaces(event.currentTarget); } }}>
            ${extraIcon('chevronDown')}<span class="map-art-row-text">${more}</span>
        </button>
    `;
    return html`<section class="map-art-card-section">
        <h3 class="map-art-card-heading">${heading}</h3>
        <ul class="map-art-rows">${places.slice(0, PLACES_SHOWN).map(place => placeTemplate(place, title, context))}</ul>
        ${toggle}
    </section>`;
}

/**
 * A trade that sells it: the trade line over its shop (shown on the map), + Cart at the end
 * @param trade - The trade
 * @param actions - The card's actions
 * @returns Template
 */
function saleTemplate(trade: Trade, actions: CardActions): TemplateResult {
    const shop = trade.shopName ?? trade.shopOwner ?? 'Shop';
    const inCart = actions.isInCart(trade);
    const line = describeTradeLine(trade);
    const stock = isTradable(trade) ? nothing : html`<span class="map-art-row-aside">out of stock</span>`;
    return html`<li class="map-art-sale">
        <span class="map-art-sale-line">${tradeLineTemplate(line)}</span>
        <button type="button" class="map-art-row-button map-art-shop" title="Show ${shop} on the map" @click=${() => { actions.showShop(trade); }}>
            ${icon('pin')}<span class="map-art-row-text">${shop}</span>${stock}
        </button>
        <button type="button" class="dialog-button map-art-add" ?disabled=${inCart} aria-label="Add ${line.get} from ${shop} to the cart"
            @click=${(event: Event) => { if (event.currentTarget instanceof HTMLButtonElement) { actions.addToCart(trade, event.currentTarget); } }}>${inCart ? '\u2713 In cart' : '+ Cart'}</button>
    </li>`;
}

/**
 * What a picture is: its size in maps, when it was sent
 * @param picture - The picture
 * @param now - Current time (unix seconds)
 * @returns e.g. "2 × 2 maps · sent today"
 */
function describeMeta(picture: GalleryPicture, now: number): string {
    const { piece } = picture;
    return [piece ? `${String(piece.width)} \u00D7 ${String(piece.height)} maps` : '', `sent ${describeDay(picture.at, now)}`].filter(Boolean).join(' \u00B7 ');
}

/**
 * Where it hangs and who sells it: a card's details, and the details dialog's
 * @param picture - The picture
 * @param context - Its actions and the time
 * @returns Template
 */
function detailsTemplate(picture: GalleryPicture, context: CardContext): TemplateResult {
    const sales = picture.sales.length > 0
        ? html`<section class="map-art-card-section"><h3 class="map-art-card-heading">For sale</h3><ul class="map-art-rows">${picture.sales.map(trade => saleTemplate(trade, context.actions))}</ul></section>`
        : nothing;
    return html`${placesTemplate(picture, context)}${sales}`;
}

/**
 * A picture's card. A small card (the page's S size) shows the picture and
 * name; its picture or info button opens the details in a dialog, so the grid
 * never moves
 * @param picture - The picture
 * @param context - Its actions and the time
 * @returns Template
 */
function cardTemplate(picture: GalleryPicture, context: CardContext): TemplateResult {
    const title = pictureTitle(picture);
    const { piece } = picture;
    const { actions } = context;
    const wide = piece !== undefined && piece.width > piece.height;
    const openSmall = (event: Event): void => {
        if (event.currentTarget instanceof HTMLElement && event.currentTarget.closest('[data-size="small"]')) { actions.openDetails(picture); }
    };
    // In arrange mode a click on the picture picks it; otherwise a small card's picture opens its details
    const clickPicture = (event: Event): void => {
        const select = event.currentTarget instanceof HTMLElement ? event.currentTarget.querySelector<HTMLButtonElement>('.map-art-card-select') : undefined;
        if (select && event.currentTarget instanceof HTMLElement && event.currentTarget.closest('[data-arranging="true"]')) {
            if (event.target !== select) { actions.toggleSelect(picture, select); }
            return;
        }
        openSmall(event);
    };
    const pieceActions = piece
        ? html`<div class="map-art-card-arrange">
            <button type="button" class="dialog-button" @click=${() => { actions.rearrange(picture); }}>Fix layout</button>
            <button type="button" class="dialog-button dialog-button--danger" @click=${(event: Event) => { if (event.currentTarget instanceof HTMLButtonElement) { actions.removePiece(picture, event.currentTarget); } }}>Remove</button>
        </div>`
        : nothing;
    return html`<li class="map-art-card ${wide ? 'map-art-card--wide' : ''}">
        <div class="map-art-card-picture" @click=${clickPicture}>
            ${pictureTemplate(picture, title)}
            <button type="button" class="map-art-card-select" aria-pressed="false" aria-label="Pick ${title} to arrange"
                @click=${(event: Event) => { if (event.currentTarget instanceof HTMLButtonElement) { actions.toggleSelect(picture, event.currentTarget); } }}>${extraIcon('check')}</button>
        </div>
        <div class="map-art-card-text">
            <header class="map-art-card-header">
                <div class="map-art-card-name">
                    <h2 class="map-art-card-title">${title}</h2>
                    <p class="map-art-card-meta">${describeMeta(picture, context.now)}</p>
                </div>
                <button type="button" class="icon-button map-art-card-open" aria-haspopup="dialog"
                    aria-label="Details of ${title}" title="Where it hangs and who sells it" @click=${openSmall}>${icon('info')}</button>
            </header>
            ${pieceActions}
            <div class="map-art-card-details">${detailsTemplate(picture, context)}</div>
        </div>
    </li>`;
}

/**
 * The cards
 * @param pictures - The pictures to show
 * @param actions - What their buttons do
 * @returns Template
 */
export function cardsTemplate(pictures: readonly GalleryPicture[], actions: CardActions): TemplateResult {
    const context = { actions, now: Math.floor(Date.now() / 1000) };
    return html`<ul class="map-art-cards">${pictures.map(picture => cardTemplate(picture, context))}</ul>`;
}

/**
 * The details dialog of a small card: its name and meta in the header, the
 * picture beside where it hangs and who sells it
 * @param picture - The picture
 * @param actions - What its buttons do
 * @param close - Closes the dialog
 * @returns Template
 */
export function detailsDialogTemplate(picture: GalleryPicture, actions: CardActions, close: () => void): TemplateResult {
    const context = { actions, now: Math.floor(Date.now() / 1000) };
    const title = pictureTitle(picture);
    return html`<header class="dialog-header">
            <h2 id="map-art-dialog-title" class="dialog-title">${title}<span class="dialog-subtitle">${describeMeta(picture, context.now)}</span></h2>
            <button type="button" class="dialog-close" aria-label="Close" @click=${close}>${icon('close')}</button>
        </header>
        <div class="dialog-body map-art-dialog-body" tabindex="-1" autofocus>
            <div class="map-art-card-picture">${pictureTemplate(picture, title)}</div>
            <div class="map-art-dialog-details">${detailsTemplate(picture, context)}</div>
        </div>`;
}