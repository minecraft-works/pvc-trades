/**
 * The Map Art gallery (ADR-049): every map art picture players sent from the
 * game, newest first, with its name, where it was seen and, when a shop
 * sells it, that trade and a button to the shop on the map. Opened from the
 * header; loaded on demand. Pictures are drawn as their rows scroll into view.
 *
 * @module map-art/map-art-gallery
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { App } from '../app/app.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { configStore } from '../stores/config-store.js';
import { describeTradeLine } from '../trade-line.js';
import { loadMapArtIndex, loadMapPicture } from './map-art-client.js';
import { buildGallery, describeAge, describeSeen, type GalleryPicture } from './map-art-index.js';
import { paintMapPicture, paintPiece, pieceCanvas } from './map-art-view.js';
import { MAP_SIZE } from './map-colors.js';

/** Which pictures the gallery shows */
type GalleryFilter = 'all' | 'sale';

const FILTERS: readonly { readonly filter: GalleryFilter; readonly label: string }[] = [
    { filter: 'all', label: 'All' },
    { filter: 'sale', label: 'For sale' },
];

/** Draws the pictures whose rows are in view, once; disconnected when the dialog closes */
let observer: IntersectionObserver | undefined;

/**
 * Draw a canvas's picture or larger picture
 * @param canvas - A row's canvas
 * @param pictures - The shown pictures, for a piece's layout
 * @param historyUrl - The history Worker
 */
function paint(canvas: HTMLCanvasElement, pictures: readonly GalleryPicture[], historyUrl: string): void {
    const key = canvas.dataset['piece'];
    const piece = key === undefined ? undefined : pictures.find(picture => picture.hash === key)?.piece;
    if (piece) {
        void paintPiece(canvas, piece, historyUrl);
        return;
    }
    void loadMapPicture(historyUrl, canvas.dataset['hash'] ?? '').then((indices) => {
        if (indices) { paintMapPicture(canvas, indices); } else { canvas.classList.add('map-art-failed'); }
    });
}

/**
 * Draw a row's picture once it scrolls into view
 * @param body - The scrolling body
 * @param pictures - The shown pictures
 * @param historyUrl - The history Worker
 */
function paintInView(body: HTMLElement, pictures: readonly GalleryPicture[], historyUrl: string): void {
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting || !(entry.target instanceof HTMLCanvasElement)) { continue; }
            observer?.unobserve(entry.target);
            paint(entry.target, pictures, historyUrl);
        }
    }, { root: body, rootMargin: '200px 0px' });
    for (const canvas of body.querySelectorAll('canvas.map-art-thumb')) { observer.observe(canvas); }
}

/**
 * The trade that sells a picture, and its shop
 * @param sale - The trade, if a shop sells it
 * @returns The line, or nothing
 */
function saleTemplate(sale: GalleryPicture['sale']): TemplateResult | typeof nothing {
    if (!sale) { return nothing; }
    const shop = sale.shopName ?? sale.shopOwner;
    const where = shop === undefined ? '' : ` · ${shop}`;
    return html`<span class="dialog-row-meta map-art-sale">${tradeLineTemplate(describeTradeLine(sale))}${where}</span>`;
}

/**
 * A picture's row: the picture, its name over where and when it was seen, and the trade that sells it
 * @param picture - The picture
 * @param now - Current time (unix seconds)
 * @param showShop - Shows a trade's shop on the map
 * @returns Template
 */
function rowTemplate(picture: GalleryPicture, now: number, showShop: (picture: GalleryPicture) => void): TemplateResult {
    const title = picture.name || 'Unnamed map';
    const { piece } = picture;
    const size = piece ? `${String(piece.width)} × ${String(piece.height)} maps` : '';
    const seen = [size, describeSeen(picture.seen), describeAge(picture.at, now)].filter(Boolean).join(' · ');
    const thumb = piece
        ? pieceCanvas({ hash: picture.hash, piece }, 'map-art-thumb map-art-thumb--piece', title)
        : html`<canvas class="map-art-thumb" width=${MAP_SIZE} height=${MAP_SIZE} data-hash=${picture.hash} role="img" aria-label=${title}></canvas>`;
    const button = picture.sale
        ? html`<button type="button" class="icon-button" title="Show the shop on the map" aria-label="Show the shop of ${title} on the map"
            @click=${() => { showShop(picture); }}>${icon('pin')}</button>`
        : nothing;
    return html`<li class="dialog-row map-art-row">
        ${thumb}
        <div class="dialog-row-main">
            <span class="dialog-row-title">${title}</span>
            <span class="dialog-row-meta">${seen}</span>
            ${saleTemplate(picture.sale)}
        </div>
        ${button}
    </li>`;
}

/**
 * The filter: all pictures, or those for sale
 * @param current - The chosen filter
 * @param choose - Chooses another
 * @returns Template
 */
function filterTemplate(current: GalleryFilter, choose: (filter: GalleryFilter) => void): TemplateResult {
    const onKey = (event: KeyboardEvent): void => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') { return; }
        event.preventDefault();
        choose(current === 'all' ? 'sale' : 'all');
    };
    return html`<div class="dialog-segmented map-art-filter" role="radiogroup" aria-label="Show" @keydown=${onKey}>
        ${FILTERS.map(({ filter, label }) => html`<button type="button" role="radio" class="dialog-segment"
            aria-checked=${filter === current ? 'true' : 'false'} tabindex=${filter === current ? '0' : '-1'}
            @click=${() => { choose(filter); }}>${label}</button>`)}
    </div>`;
}

/**
 * What the body says instead of rows
 * @param text - The message
 * @returns Template
 */
function emptyTemplate(text: string): TemplateResult {
    return html`<p class="map-art-empty">${text}</p>`;
}

/**
 * Draw the gallery's body for a filter
 * @param context - The dialog's parts and what its buttons do
 * @param context.body - The scrolling body
 * @param context.pictures - Every picture
 * @param context.historyUrl - The history Worker
 * @param context.showShop - Shows a trade's shop on the map
 * @param filter - Which pictures to show
 */
function drawBody(context: { body: HTMLElement; pictures: readonly GalleryPicture[]; historyUrl: string; showShop: (picture: GalleryPicture) => void }, filter: GalleryFilter): void {
    const { body, pictures, historyUrl, showShop } = context;
    const shown = filter === 'sale' ? pictures.filter(picture => picture.sale) : pictures;
    const now = Math.floor(Date.now() / 1000);
    const empty = filter === 'sale' ? 'None of these pictures is for sale in a shop right now.' : 'No map art yet.';
    const rows = shown.length === 0
        ? emptyTemplate(empty)
        : html`<ul class="dialog-rows">${shown.map(picture => rowTemplate(picture, now, showShop))}</ul>`;
    replaceContent(body, html`${filterTemplate(filter, (next) => { drawBody(context, next); body.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(); })}${rows}`);
    paintInView(body, shown, historyUrl);
}

/**
 * Draw the dialog's frame
 * @param dialog - The dialog
 * @param subtitle - What the title's muted part says
 * @returns The scrolling body
 */
function drawFrame(dialog: HTMLDialogElement, subtitle: string): HTMLElement | undefined {
    replaceContent(dialog, html`<header class="dialog-header"><h2 id="map-art-title" class="dialog-title">Map Art<span class="dialog-subtitle">${subtitle}</span></h2>
        <button type="button" class="dialog-close" aria-label="Close">${icon('close')}</button></header>
        <div class="dialog-body map-art-gallery" tabindex="-1" autofocus></div>`);
    dialog.querySelector('.dialog-close')?.addEventListener('click', () => { dialog.close(); });
    return dialog.querySelector<HTMLElement>('.dialog-body') ?? undefined;
}

/**
 * Open the Map Art gallery
 * @param app - The app's handlers: the trades on sale and the shop map
 */
export function openMapArtGallery(app: App): void {
    const dialog = document.querySelector<HTMLDialogElement>('#map-art-dialog');
    if (!dialog) { return; }
    const { historyUrl } = configStore.get();
    const body = drawFrame(dialog, 'seen in the game');
    if (!body) { return; }
    dialog.addEventListener('close', () => { observer?.disconnect(); }, { once: true });
    openDialog(dialog);
    if (historyUrl === undefined) {
        replaceContent(body, emptyTemplate('Map art isn\'t available here.'));
        return;
    }
    replaceContent(body, emptyTemplate('Loading map art\u2026'));
    void loadMapArtIndex(historyUrl).then((index) => {
        if (!dialog.open) { return; }
        if (!index) {
            replaceContent(body, emptyTemplate('Couldn\'t load the map art. Check your connection and try again.'));
            return;
        }
        const pictures = buildGallery(index, app.dataLoader.getAllTrades());
        const count = `${String(pictures.length)} picture${pictures.length === 1 ? '' : 's'} seen in the game`;
        dialog.querySelector('.dialog-subtitle')?.replaceChildren(count);
        const showShop = ({ sale }: GalleryPicture): void => {
            if (!sale) { return; }
            dialog.close();
            app.shopMapDialog.openShop(sale.x, sale.y, sale.z, sale.world);
        };
        drawBody({ body, pictures, historyUrl, showShop }, 'all');
    });
}
