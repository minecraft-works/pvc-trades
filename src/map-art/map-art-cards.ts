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

/**
 * Where it hangs: every item frame, each a button that shows it on the map;
 * without one, where a player last saw it
 * @param picture - The picture
 * @param context - Its actions and the time
 * @returns Template
 */
function placesTemplate(picture: GalleryPicture, context: CardContext): TemplateResult {
    const title = pictureTitle(picture);
    const places = picture.places.length > 0 ? picture.places : [picture.seen].filter(place => place !== undefined);
    const heading = picture.places.length > 0 ? 'Seen at' : 'Last seen at';
    if (places.length === 0) {
        return html`<p class="map-art-card-none">Nobody said where it hangs yet.</p>`;
    }
    return html`<h3 class="map-art-card-heading">${heading}</h3>
        <ul class="map-art-places">${places.map((place) => {
        const where = describePlace(place);
        return html`<li><button type="button" class="map-art-place" title="Show ${where} on the map" @click=${() => { context.actions.showPlace(place, title); }}>
            ${icon('pin')}<span class="map-art-place-where">${where}</span>${place.at === undefined ? nothing : html`<span class="map-art-muted">seen ${describeDay(place.at, context.now)}</span>`}
        </button></li>`;
    })}</ul>`;
}

/**
 * A trade that sells it: the trade line, its shop (shown on the map) and + Cart
 * @param trade - The trade
 * @param actions - The card's actions
 * @returns Template
 */
function saleTemplate(trade: Trade, actions: CardActions): TemplateResult {
    const shop = trade.shopName ?? trade.shopOwner ?? 'Shop';
    const inCart = actions.isInCart(trade);
    const line = describeTradeLine(trade);
    const stock = isTradable(trade) ? nothing : html`<span class="map-art-muted"> · out of stock</span>`;
    return html`<li class="map-art-sale">
        <div class="map-art-sale-main">
            <span class="map-art-sale-line">${tradeLineTemplate(line)}</span>
            <button type="button" class="map-art-place map-art-shop" title="Show ${shop} on the map" @click=${() => { actions.showShop(trade); }}>
                ${icon('pin')}<span class="map-art-place-where">${shop}</span>${stock}
            </button>
        </div>
        <button type="button" class="dialog-button map-art-add" ?disabled=${inCart} aria-label="Add ${line.get} from ${shop} to the cart"
            @click=${(event: Event) => { if (event.currentTarget instanceof HTMLButtonElement) { actions.addToCart(trade, event.currentTarget); } }}>${inCart ? '\u2713 In cart' : '+ Cart'}</button>
    </li>`;
}

/**
 * A picture's card
 * @param picture - The picture
 * @param context - Its actions and the time
 * @returns Template
 */
function cardTemplate(picture: GalleryPicture, context: CardContext): TemplateResult {
    const title = pictureTitle(picture);
    const { piece } = picture;
    const meta = [piece ? `${String(piece.width)} \u00D7 ${String(piece.height)} maps` : '', `sent ${describeDay(picture.at, context.now)}`].filter(Boolean).join(' \u00B7 ');
    const wide = piece !== undefined && piece.width > piece.height;
    const sales = picture.sales.length > 0
        ? html`<h3 class="map-art-card-heading">For sale</h3><ul class="map-art-sales">${picture.sales.map(trade => saleTemplate(trade, context.actions))}</ul>`
        : nothing;
    return html`<li class="map-art-card ${wide ? 'map-art-card--wide' : ''}">
        <div class="map-art-card-picture">${pictureTemplate(picture, title)}</div>
        <div class="map-art-card-text">
            <h2 class="map-art-card-title">${title}</h2>
            <p class="map-art-muted">${meta}</p>
            ${placesTemplate(picture, context)}
            ${sales}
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
