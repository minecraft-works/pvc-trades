/**
 * The photos of the Map Art page (ADR-049 section 10): every picture or larger
 * picture as a photo in justified rows, wide walls wide, nothing cropped, no
 * text. A photo for sale has a faint tag to its trades; a click opens it large in
 * the viewer (map-art-viewer.ts) with where it hangs and who sells it. Sorted
 * by Similar, each group starts a new line under a line with its count and
 * main colours (section 15). Lazy, with the page.
 *
 * @module map-art/map-art-cards
 */

import { html, nothing, type TemplateResult } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';

import { MAP_SIZE, mapColor } from '../contracts/map-colors.js';
import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import type { Trade } from '../types.js';
import type { PhotoGroup } from './map-art-grouping.js';
import type { GalleryPicture, MapArtPlace } from './map-art-index.js';
import { describeSales, type PictureSearch } from './map-art-sales.js';
import { stackBadgeTemplate, stackSize } from './map-art-stack-view.js';
import { pieceCanvas } from './map-art-view.js';

/** What the photos' and the viewer's buttons do */
export interface CardActions {
    /** Show places on the map, each titled with the picture's name: one alone, several at once */
    readonly showPlaces: (places: readonly MapArtPlace[], title: string, picture: GalleryPicture) => void;
    /** Show a trade's shop on the map */
    readonly showShop: (trade: Trade) => void;
    /** The search that lists a picture's trades, counting what it lists */
    readonly salesSearch: (picture: GalleryPicture) => PictureSearch | undefined;
    /** Show the trades that sell a picture in the Trades view */
    readonly showTrades: (search: PictureSearch) => void;
    /** Put a trade in the cart */
    readonly addToCart: (trade: Trade) => void;
    /** Whether a trade is in the cart */
    readonly isInCart: (trade: Trade) => boolean;
    /** Show a picture large in the viewer */
    readonly openDetails: (picture: GalleryPicture) => void;
    /** Arrange mode: add a picture to the maps to arrange, or take it off */
    readonly toggleSelect: (picture: GalleryPicture) => void;
    /** Arrange mode: whether a picture is picked */
    readonly isPicked: (picture: GalleryPicture) => boolean;
    /** Lay out a larger picture again */
    readonly rearrange: (picture: GalleryPicture) => void;
    /** Take a larger picture off the website (its button asks once more first) */
    readonly removePiece: (picture: GalleryPicture, button: HTMLButtonElement) => void;
    /** Arrange mode: a stack's buttons (Unstack, Automatic) */
    readonly stackEdit: (picture: GalleryPicture) => TemplateResult | typeof nothing;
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
 * A photo's faint tag, for a picture shops have in stock: its trades in the Trades view
 * @param picture - The picture
 * @param actions - What it does
 * @returns Template, or nothing
 */
function tradesTemplate(picture: GalleryPicture, actions: CardActions): TemplateResult | typeof nothing {
    const search = actions.salesSearch(picture);
    if (!search) { return nothing; }
    const title = pictureTitle(picture);
    return html`<button type="button" class="map-art-photo-trades" aria-label="${describeSales(search)} of ${title}" title="Show the ${describeSales(search)} of ${title}"
        @click=${() => { actions.showTrades(search); }}>${extraIcon('tag')}</button>`;
}

/**
 * A photo's faint pin with how many item frames it hangs in: all of them on one map
 * @param picture - The picture
 * @param actions - What it does
 * @returns Template, or nothing when nobody said where it hangs
 */
function placesTemplate(picture: GalleryPicture, actions: CardActions): TemplateResult | typeof nothing {
    const { places } = picture;
    if (places.length === 0) { return nothing; }
    const title = pictureTitle(picture);
    const where = places.length === 1 ? '1 place' : `${String(places.length)} places`;
    return html`<button type="button" class="map-art-photo-places" aria-label="Where ${title} hangs: ${where}" title="Hangs at ${where}: show on the map"
        @click=${() => { actions.showPlaces(places, title, picture); }}>${icon('pin')}<span class="map-art-photo-places-count">${places.length}</span></button>`;
}

/**
 * A photo: the picture (a stack of near copies drawn as cards behind it, with
 * their count), a faint pin to where it hangs and a tag to its trades when it
 * is for sale, and the pick button and stack buttons of arrange mode
 * @param picture - The picture
 * @param actions - What its buttons do
 * @returns Template
 */
function photoTemplate(picture: GalleryPicture, actions: CardActions): TemplateResult {
    const title = pictureTitle(picture);
    const size = stackSize(picture);
    const label = size > 1 ? `${title}, ${String(size)} near copies` : title;
    // In arrange mode a click picks it; otherwise it opens large
    const open = (event: Event): void => {
        if (event.currentTarget instanceof HTMLElement && event.currentTarget.closest('[data-arranging="true"]')) {
            actions.toggleSelect(picture);
            return;
        }
        actions.openDetails(picture);
    };
    return html`<li class="map-art-photo" style="--ratio: ${pictureRatio(picture)}" data-hash=${picture.hash} data-copies=${size > 1 ? size : nothing}>
        <button type="button" class="map-art-photo-open view-placeholder" aria-haspopup="dialog" aria-label=${label} title=${label} @click=${open}>
            ${pictureTemplate(picture, 'map-art-thumb')}
        </button>
        <button type="button" class="map-art-card-select" aria-pressed=${String(actions.isPicked(picture))} aria-label="Pick ${title} to arrange"
            @click=${() => { actions.toggleSelect(picture); }}>${extraIcon('check')}</button>
        <div class="map-art-photo-badges">${placesTemplate(picture, actions)}${tradesTemplate(picture, actions)}</div>
        ${stackBadgeTemplate(picture)}
        ${actions.stackEdit(picture)}
    </li>`;
}

/** What a group's line offers in arrange mode */
export interface GroupActions {
    /** Put the picked photos in this group (an automatic one becomes a group made by hand) */
    readonly moveHere: (index: number) => void;
    /** Ungroup a group made by hand: its photos go back to the automatic grouping */
    readonly ungroup: (id: string) => void;
}

/**
 * The line over a group: its count, its main colours, whether it was made by
 * hand and, in arrange mode, Move here and Ungroup
 * @param group - The group
 * @param index - Its place on the page
 * @param actions - What the arrange buttons do
 * @returns Template
 */
function dividerTemplate(group: PhotoGroup<GalleryPicture>, index: number, actions: GroupActions): TemplateResult {
    const count = group.photos.length === 1 ? '1 picture' : `${String(group.photos.length)} pictures`;
    const label = group.id === undefined ? `${count}, grouped by colour` : `${count}, grouped by hand`;
    const dots = group.colors.map((colour) => {
        const [red, green, blue] = mapColor(colour);
        return html`<span class="map-art-group-dot" style="background: rgb(${red} ${green} ${blue})"></span>`;
    });
    const { id } = group;
    return html`<div class="view-divider map-art-group-divider" role="separator" aria-label=${label}>
        <span class="view-divider-pill map-art-group-pill" title=${label}>
            <span class="map-art-group-dots" aria-hidden="true">${dots}</span>
            <span class="map-art-group-count">${count}</span>
            ${id === undefined ? nothing : html`<span class="map-art-group-hand">by hand</span>`}
        </span>
        <span class="map-art-group-edit">
            <button type="button" class="dialog-button map-art-group-move" title="Put the picked pictures in this group"
                @click=${() => { actions.moveHere(index); }}>Move here</button>
            ${id === undefined ? nothing : html`<button type="button" class="dialog-button map-art-group-ungroup"
                title="Let the colours group these pictures again" @click=${() => { actions.ungroup(id); }}>Ungroup</button>`}
        </span>
    </div>`;
}

/**
 * A group of photos, in justified rows
 * @param group - The group
 * @param index - Its place on the page
 * @param context - What the buttons do, and whether the groups are shown (sorted by Similar)
 * @returns Template
 */
function groupTemplate(group: PhotoGroup<GalleryPicture>, index: number, context: CardsContext): TemplateResult {
    // The last item takes the rest of the last row, so its photos keep their size. Each photo
    // is kept by its picture from one drawing to the next: its canvas stays painted
    const photos = html`<ul class="map-art-photos">${repeat(group.photos, picture => picture.hash, picture => photoTemplate(picture, context.actions))}<li class="map-art-photos-end" aria-hidden="true"></li></ul>`;
    if (!context.groupActions) { return photos; }
    return html`<section class="map-art-group" data-group-index=${index} data-group=${group.id ?? nothing} data-by-hand=${String(group.id !== undefined)}>
        ${dividerTemplate(group, index, context.groupActions)}${photos}
    </section>`;
}

/** What the photos need to be drawn */
interface CardsContext {
    readonly actions: CardActions;
    /** Sorted by Similar: the groups are shown, with these arrange actions */
    readonly groupActions?: GroupActions | undefined;
}

/**
 * The photos, in justified rows; sorted by Similar, each group starts a new line under its own line
 * @param groups - The pictures to show, in groups
 * @param actions - What their buttons do
 * @param groupActions - Sorted by Similar: what the groups' arrange buttons do
 * @param more - More photos are to come: an end the next batch is drawn at when it nears the view (map-art-batches-view.ts)
 * @returns Template
 */
export function cardsTemplate(groups: readonly PhotoGroup<GalleryPicture>[], actions: CardActions, groupActions?: GroupActions, more = false): TemplateResult {
    const end = more ? html`<div class="map-art-photos-more" aria-hidden="true"></div>` : nothing;
    return html`${groups.map((group, index) => groupTemplate(group, index, { actions, groupActions }))}${end}`;
}
