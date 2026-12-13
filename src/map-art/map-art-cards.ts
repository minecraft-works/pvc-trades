/**
 * The photos of the Map Art page (ADR-049 section 10): every picture or larger
 * picture as a photo in justified rows, wide walls wide, nothing cropped, no
 * text. A photo for sale has a faint cart button; a click opens it large in
 * the viewer (map-art-viewer.ts) with where it hangs and who sells it. Lazy,
 * with the page.
 *
 * @module map-art/map-art-cards
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { isTradable } from '../library.js';
import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import type { GalleryPicture, MapArtPlace } from './map-art-index.js';
import { pieceCanvas } from './map-art-view.js';
import { MAP_SIZE } from './map-colors.js';

/** What the photos' and the viewer's buttons do */
export interface CardActions {
    /** Show a place on the map, titled with the picture's name */
    readonly showPlace: (place: MapArtPlace, title: string) => void;
    /** Show a trade's shop on the map */
    readonly showShop: (trade: Trade) => void;
    /** Put a trade in the cart */
    readonly addToCart: (trade: Trade) => void;
    /** Whether a trade is in the cart */
    readonly isInCart: (trade: Trade) => boolean;
    /** Show a picture large in the viewer */
    readonly openDetails: (picture: GalleryPicture) => void;
    /** Arrange mode: add a picture to the maps to arrange, or take it off */
    readonly toggleSelect: (picture: GalleryPicture, button: HTMLButtonElement) => void;
    /** Lay out a larger picture again */
    readonly rearrange: (picture: GalleryPicture) => void;
    /** Take a larger picture off the website (its button asks once more first) */
    readonly removePiece: (picture: GalleryPicture, button: HTMLButtonElement) => void;
}

/** The widest and tallest a photo's shape is taken to be, so one wall can't take a whole row or none */
const RATIO_LIMITS = { min: 0.5, max: 4 } as const;

/**
 * A picture's name, or what it is without one
 * @param picture - The picture
 * @returns Its title
 */
export function pictureTitle(picture: GalleryPicture): string {
    return picture.name || 'Unnamed map';
}

/**
 * The picture: a map, or the maps of a wall in their places
 * @param picture - The picture
 * @param className - The canvas's class
 * @returns Template
 */
export function pictureTemplate(picture: GalleryPicture, className: string): TemplateResult {
    const { piece } = picture;
    const title = pictureTitle(picture);
    return piece
        ? pieceCanvas({ hash: picture.hash, piece }, className, title)
        : html`<canvas class=${className} width=${MAP_SIZE} height=${MAP_SIZE} data-hash=${picture.hash} role="img" aria-label=${title}></canvas>`;
}

/**
 * A picture's shape: width over height
 * @param picture - The picture
 * @returns The ratio, within limits
 */
export function pictureRatio(picture: GalleryPicture): number {
    const ratio = picture.piece ? picture.piece.width / picture.piece.height : 1;
    return Math.min(RATIO_LIMITS.max, Math.max(RATIO_LIMITS.min, ratio));
}

/**
 * The trade the cart button buys: the first that sells it in stock
 * @param picture - The picture
 * @returns The trade, or undefined when none is in stock
 */
function buyableTrade(picture: GalleryPicture): Trade | undefined {
    return picture.sales.find(trade => isTradable(trade));
}

/**
 * Show a cart button as done: the trade is in the cart
 * @param button - The button
 */
function markInCart(button: HTMLButtonElement): void {
    button.disabled = true;
    button.classList.add('is-in-cart');
    button.setAttribute('aria-label', 'In the cart');
    button.title = 'In the cart';
}

/**
 * A photo's faint cart button, for a picture on sale in stock
 * @param picture - The picture
 * @param actions - What it does
 * @returns Template, or nothing
 */
function buyTemplate(picture: GalleryPicture, actions: CardActions): TemplateResult | typeof nothing {
    const trade = buyableTrade(picture);
    if (!trade) { return nothing; }
    const line = describeTradeLine(trade);
    const shop = trade.shopName ?? trade.shopOwner ?? 'a shop';
    const inCart = actions.isInCart(trade);
    const label = inCart ? 'In the cart' : `Add to the cart: ${line.give} \u2192 ${line.get} at ${shop}`;
    const buy = (event: Event): void => {
        if (!(event.currentTarget instanceof HTMLButtonElement)) { return; }
        actions.addToCart(trade);
        markInCart(event.currentTarget);
    };
    return html`<button type="button" class="map-art-photo-buy ${inCart ? 'is-in-cart' : ''}" ?disabled=${inCart} aria-label=${label} title=${label}
        @click=${buy}>${inCart ? extraIcon('check') : icon('cart')}</button>`;
}

/**
 * A photo: the picture, a faint cart button when it is for sale, and the pick button of arrange mode
 * @param picture - The picture
 * @param actions - What its buttons do
 * @returns Template
 */
function photoTemplate(picture: GalleryPicture, actions: CardActions): TemplateResult {
    const title = pictureTitle(picture);
    // In arrange mode a click picks it; otherwise it opens large
    const open = (event: Event): void => {
        const photo = event.currentTarget instanceof HTMLElement ? event.currentTarget.closest('.map-art-photo') : undefined;
        const select = photo?.querySelector<HTMLButtonElement>('.map-art-card-select');
        if (select && photo?.closest('[data-arranging="true"]')) {
            actions.toggleSelect(picture, select);
            return;
        }
        actions.openDetails(picture);
    };
    return html`<li class="map-art-photo" style="--ratio: ${pictureRatio(picture)}" data-hash=${picture.hash}>
        <button type="button" class="map-art-photo-open" aria-haspopup="dialog" aria-label=${title} title=${title} @click=${open}>
            ${pictureTemplate(picture, 'map-art-thumb')}
        </button>
        <button type="button" class="map-art-card-select" aria-pressed="false" aria-label="Pick ${title} to arrange"
            @click=${(event: Event) => { if (event.currentTarget instanceof HTMLButtonElement) { actions.toggleSelect(picture, event.currentTarget); } }}>${extraIcon('check')}</button>
        ${buyTemplate(picture, actions)}
    </li>`;
}

/**
 * A group of photos, in justified rows
 * @param pictures - Its pictures
 * @param actions - What their buttons do
 * @returns Template
 */
function groupTemplate(pictures: readonly GalleryPicture[], actions: CardActions): TemplateResult {
    // The last item takes the rest of the last row, so its photos keep their size
    return html`<ul class="map-art-photos">${pictures.map(picture => photoTemplate(picture, actions))}<li class="map-art-photos-end" aria-hidden="true"></li></ul>`;
}

/**
 * The photos, in justified rows; each group (of like photos, sorted by Similar) starts a new line
 * @param groups - The pictures to show, in groups
 * @param actions - What their buttons do
 * @returns Template
 */
export function cardsTemplate(groups: readonly (readonly GalleryPicture[])[], actions: CardActions): TemplateResult {
    return html`${groups.map(pictures => groupTemplate(pictures, actions))}`;
}
