/**
 * The Map Art page (ADR-049 section 10): every map art picture players sent
 * from the game, as cards over the trades (which stay as they were, inert,
 * underneath): the picture large, where it hangs and the trades that sell it.
 * Opened at `#map-art` by map-art-rows.ts; loaded on demand.
 *
 * @module map-art/map-art-page
 */

import { html, type TemplateResult } from 'lit-html';

import type { App } from '../app/app.js';
import { openCartDialog } from '../app/cart-setup.js';
import { isHiddenTrade } from '../app/hidden-shops-setup.js';
import { refreshCartButtonStates } from '../cart/cart-actions.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { configStore } from '../stores/config-store.js';
import { cartStore } from '../stores/index.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import { type CardActions, cardsTemplate } from './map-art-cards.js';
import { loadMapArtIndex, loadMapPicture } from './map-art-client.js';
import { buildGallery, type GalleryPicture } from './map-art-index.js';
import { paintMapPicture, paintPiece } from './map-art-view.js';

/** Which pictures the page shows */
type PageFilter = 'all' | 'sale';

const FILTERS: readonly { readonly filter: PageFilter; readonly label: string }[] = [
    { filter: 'all', label: 'All' },
    { filter: 'sale', label: 'For sale' },
];

/** The parts of the page the Map Art page covers: inert while it shows */
const COVERED = 'body > header, body > main';

/** Draws the pictures whose cards are in view, once; disconnected when the page hides */
let observer: IntersectionObserver | undefined;

/** What had the focus before the page showed, to get it back */
let focusBefore: HTMLElement | undefined;

/** Leaves the page (Back, ✕, Esc): set by {@link showMapArtPage} */
let leave: () => void = () => { /* not shown yet */ };

/** What the title says after "Map Art": how many pictures, once known */
let count = '';

/**
 * The page's element
 * @returns It, or undefined
 */
function pageElement(): HTMLElement | undefined {
    return document.querySelector<HTMLElement>('#map-art-page') ?? undefined;
}

/**
 * Draw a canvas's picture or larger picture
 * @param canvas - A card's canvas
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
 * Draw a card's picture once it scrolls into view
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
    }, { root: body, rootMargin: '400px 0px' });
    for (const canvas of body.querySelectorAll('canvas.map-art-thumb')) { observer.observe(canvas); }
}

/**
 * The filter: all pictures, or those for sale
 * @param current - The chosen filter
 * @param choose - Chooses another
 * @returns Template
 */
function filterTemplate(current: PageFilter, choose: (filter: PageFilter) => void): TemplateResult {
    const onKey = (event: KeyboardEvent): void => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') { return; }
        event.preventDefault();
        choose(current === 'all' ? 'sale' : 'all');
    };
    return html`<div class="dialog-segmented" role="radiogroup" aria-label="Show" @keydown=${onKey}>
        ${FILTERS.map(({ filter, label }) => html`<button type="button" role="radio" class="dialog-segment"
            aria-checked=${filter === current ? 'true' : 'false'} tabindex=${filter === current ? '0' : '-1'}
            @click=${() => { choose(filter); }}>${label}</button>`)}
    </div>`;
}

/**
 * What the body says instead of cards
 * @param text - The message
 * @returns Template
 */
function emptyTemplate(text: string): TemplateResult {
    return html`<p class="map-art-empty">${text}</p>`;
}

/**
 * Draw the page's frame: its bar (back, title, filter, cart) and a scrolling body
 * @param page - The page's element
 * @param app - The app's handlers
 * @param filter - The filter and how to change it, once the pictures are in
 * @param filter.current - The chosen filter
 * @param filter.choose - Chooses another
 * @returns The body
 */
function drawFrame(page: HTMLElement, app: App, filter?: { readonly current: PageFilter; readonly choose: (filter: PageFilter) => void }): HTMLElement | undefined {
    replaceContent(page, html`<header class="map-art-page-bar">
            <button type="button" class="icon-button map-art-back" title="Back to the trades (Esc)" aria-label="Back to the trades" @click=${() => { leave(); }}>${icon('close')}</button>
            <h1 id="map-art-page-title" class="map-art-page-title">Map Art<span class="map-art-page-count">${count}</span></h1>
            ${filter ? filterTemplate(filter.current, filter.choose) : ''}
            <button type="button" class="icon-button map-art-cart" title="Shopping cart" aria-label="Open shopping cart" @click=${() => { openCartDialog(app, true); }}>${icon('cart')}</button>
        </header>
        <div class="map-art-page-body" tabindex="-1"></div>`);
    return page.querySelector<HTMLElement>('.map-art-page-body') ?? undefined;
}

/**
 * What the cards' buttons do
 * @param app - The app's handlers
 * @returns The actions
 */
function cardActions(app: App): CardActions {
    return {
        showPlace: (place, title) => { app.shopMapDialog.openShop(place.x, place.y, place.z, place.world, title); },
        showShop: (trade) => { app.shopMapDialog.openShop(trade.x, trade.y, trade.z, trade.world); },
        isInCart: trade => cartStore.has(trade),
        addToCart: (trade: Trade, button) => {
            if (!cartStore.has(trade)) { cartStore.add(trade); }
            button.textContent = '\u2713 In cart';
            button.disabled = true;
            refreshCartButtonStates();
            showToast({ message: `${describeTradeLine(trade).get} is in the cart`, action: { label: 'Open cart', run: () => { openCartDialog(app, false); } } });
        },
    };
}

/**
 * Draw the cards for a filter
 * @param page - The page's element
 * @param app - The app's handlers
 * @param pictures - Every picture
 * @param filter - Which to show
 */
function drawCards(page: HTMLElement, app: App, pictures: readonly GalleryPicture[], filter: PageFilter): void {
    const historyUrl = configStore.get().historyUrl ?? '';
    const choose = (next: PageFilter): void => {
        drawCards(page, app, pictures, next);
        page.querySelector<HTMLElement>('.dialog-segment[aria-checked="true"]')?.focus();
    };
    const body = drawFrame(page, app, { current: filter, choose });
    if (!body) { return; }
    const shown = filter === 'sale' ? pictures.filter(picture => picture.sales.length > 0) : pictures;
    const empty = filter === 'sale' ? 'None of these pictures is for sale in a shop right now.' : 'No map art yet.';
    replaceContent(body, shown.length === 0 ? emptyTemplate(empty) : cardsTemplate(shown, cardActions(app)));
    paintInView(body, shown, historyUrl);
}

/**
 * Show the trades again, as they were
 */
export function hideMapArtPage(): void {
    const page = pageElement();
    if (!page || page.hidden) { return; }
    observer?.disconnect();
    page.hidden = true;
    for (const covered of document.querySelectorAll<HTMLElement>(COVERED)) { covered.inert = false; }
    focusBefore?.focus();
    focusBefore = undefined;
}

/**
 * Show the Map Art page over the trades and load its pictures
 * @param app - The app's handlers: the trades on sale, the cart and the shop map
 * @param onLeave - Leaves the page (its ✕ and Esc): goes back in history
 */
export function showMapArtPage(app: App, onLeave: () => void): void {
    const page = pageElement();
    if (!page) { return; }
    leave = onLeave;
    if (page.hidden) {
        focusBefore = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    }
    if (!page.dataset['ready']) {
        page.dataset['ready'] = 'true';
        page.addEventListener('keydown', (event) => { if (event.key === 'Escape') { leave(); } });
    }
    for (const covered of document.querySelectorAll<HTMLElement>(COVERED)) { covered.inert = true; }
    page.hidden = false;
    count = '';
    const body = drawFrame(page, app);
    body?.focus();
    const { historyUrl } = configStore.get();
    if (!body || historyUrl === undefined) {
        if (body) { replaceContent(body, emptyTemplate('Map art isn\'t available here.')); }
        return;
    }
    replaceContent(body, emptyTemplate('Loading map art\u2026'));
    void loadMapArtIndex(historyUrl).then((index) => {
        if (page.hidden) { return; }
        if (!index) {
            replaceContent(body, emptyTemplate('Couldn\'t load the map art. Check your connection and try again.'));
            return;
        }
        const trades = app.dataLoader.getAllTrades().filter(trade => !isHiddenTrade(trade));
        const pictures = buildGallery(index, trades);
        count = `${String(pictures.length)} picture${pictures.length === 1 ? '' : 's'} seen in the game`;
        drawCards(page, app, pictures, 'all');
        page.querySelector<HTMLElement>('.map-art-page-body')?.focus();
    });
}
