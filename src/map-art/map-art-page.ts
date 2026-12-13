/**
 * The Map Art page (ADR-049 section 10): every map art picture players sent
 * from the game, as photos over the trades (which stay as they were, inert,
 * underneath), like a photo gallery: the pictures only, a faint cart button on
 * those for sale; a click opens one large with where it hangs and who sells it
 * (map-art-viewer.ts). The wiring: it loads the pictures, keeps the page's
 * state (map-art-page-state.ts) and draws it (map-art-page-view.ts, the photos
 * with map-art-cards.ts). Opened at `#map-art` through map-art-page-loader.ts;
 * loaded on demand.
 *
 * @module map-art/map-art-page
 */

import { nothing } from 'lit-html';

import type { App } from '../app/app.js';
import { openCartDialog } from '../app/cart-setup.js';
import { isHiddenTrade } from '../app/hidden-shops-setup.js';
import { refreshCartButtonStates } from '../cart/cart-actions.js';
import { replaceContent } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { configStore } from '../stores/config-store.js';
import { cartStore } from '../stores/index.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import { canArrange } from './map-art-arrange-api.js';
import { arrangeBarTemplate, arrangeToggleTemplate, clearSelection, isArranging, pickedPictures, rearrange, removeClicked, toggleSelect } from './map-art-arrange-mode.js';
import { type CardActions, cardsTemplate } from './map-art-cards.js';
import { loadMapArtGroups, loadMapArtIndex, loadMapArtSignatures, loadMapPicture } from './map-art-client.js';
import { attachGroupDrag, groupActions, groupBarTemplate, type GroupEditContext } from './map-art-group-edit.js';
import { buildGallery, type GalleryPicture } from './map-art-index.js';
import { type CardSize, describeCount, type PageFilter, type PageState, parseCardSize, photosOf, showPhotos, startPageState } from './map-art-page-state.js';
import { emptyTemplate, focusChosen, frameTemplate, PAGE_BODY, type PageControls, showCardSize } from './map-art-page-view.js';
import type { MapArtSort } from './map-art-sort.js';
import { savedSort } from './map-art-sort-menu.js';
import { paintMapPicture, paintPiece } from './map-art-view.js';
import { closeViewer, openViewer } from './map-art-viewer.js';

/** Where the card size is kept; only this lazy page reads it, so it stays out of the initial bundle's STORAGE_KEYS */
const SIZE_KEY = 'shop-trades-map-art-size';

/** The parts of the page the Map Art page covers: inert while it shows */
const COVERED = 'body > header, body > main';

/** Draws the pictures whose cards are in view, once; disconnected when the page hides */
let observer: IntersectionObserver | undefined;

/** What had the focus before the page showed, to get it back */
let focusBefore: HTMLElement | undefined;

/** Leaves the page (Back, ✕, Esc): set by {@link showMapArtPage} */
let leave: () => void = () => { /* not shown yet */ };

/** What the page shows: started afresh each time it shows, keeping the colours and groups loaded */
let state: PageState = startPageState({ cardSize: 'large', sort: 'newest' });

/**
 * The card size the player chose last time
 * @returns It, large at first
 */
function savedSize(): CardSize {
    try {
        return parseCardSize(localStorage.getItem(SIZE_KEY));
    } catch {
        return 'large';
    }
}

/**
 * Keep the card size for next time
 * @param size - The chosen size
 */
function saveSize(size: CardSize): void {
    try {
        localStorage.setItem(SIZE_KEY, size);
    } catch {
        // Private mode: it lasts this visit
    }
}

/**
 * Load the colour signatures when the photos are sorted by Similar and they
 * aren't in yet, and the groups made by hand; a failure is told, and the photos stay newest first
 */
async function loadSignaturesIfSimilar(): Promise<void> {
    const { historyUrl } = configStore.get();
    if (state.sort !== 'similar' || historyUrl === undefined) { return; }
    // Cached once loaded; a change by hand replaces the loaded copy
    const handGroups = await loadMapArtGroups(historyUrl);
    state = { ...state, handGroups };
    if (state.signatures) { return; }
    const signatures = await loadMapArtSignatures(historyUrl);
    state = { ...state, signatures };
    if (!signatures) { showToast({ message: 'Couldn\u2019t load the colours to sort by. Check your connection and try again.', tone: 'alert' }); }
}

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
 * Draw the page's frame: its bar and an empty scrolling body
 * @param page - The page's element
 * @param app - The app's handlers
 * @param controls - The filter, order, size and arrange controls, once the pictures are in
 * @returns The body
 */
function drawFrame(page: HTMLElement, app: App, controls?: PageControls): HTMLElement | undefined {
    replaceContent(page, frameTemplate({
        count: state.count,
        cardSize: state.cardSize,
        arranging: isArranging(),
        leave: () => { leave(); },
        openCart: () => { openCartDialog(app, true); },
        controls,
    }));
    return page.querySelector<HTMLElement>(PAGE_BODY) ?? undefined;
}

/**
 * What the photos' and the viewer's buttons do
 * @param app - The app's handlers
 * @param page - The page's element
 * @param listed - The photos shown, for the viewer's ‹ ›
 * @returns The actions
 */
function cardActions(app: App, page: HTMLElement, listed: readonly GalleryPicture[]): CardActions {
    const historyUrl = configStore.get().historyUrl ?? '';
    const refresh = (): void => { refreshPage(page, app); };
    const actions: CardActions = {
        showPlace: (place, title) => { app.shopMapDialog.openShop(place.x, place.y, place.z, place.world, title); },
        showShop: (trade) => { app.shopMapDialog.openShop(trade.x, trade.y, trade.z, trade.world); },
        isInCart: trade => cartStore.has(trade),
        addToCart: (trade: Trade) => {
            if (!cartStore.has(trade)) { cartStore.add(trade); }
            refreshCartButtonStates();
            showToast({ message: `${describeTradeLine(trade).get} is in the cart`, action: { label: 'Open cart', run: () => { openCartDialog(app, false); } } });
        },
        openDetails: (picture) => {
            openViewer({ actions, pictures: listed, index: Math.max(0, listed.indexOf(picture)), arrangeable: canArrange(), paint: (canvas) => { paint(canvas, listed, historyUrl); } });
        },
        toggleSelect: (picture, button) => { toggleSelect(page, picture, button); },
        rearrange: (picture) => { rearrange(picture, historyUrl, refresh); },
        removePiece: (picture, button) => { removeClicked(picture, button, { historyUrl, refresh: () => { closeViewer(); refresh(); } }); },
    };
    return actions;
}

/** The page, the app and every picture */
interface PageContext {
    readonly page: HTMLElement;
    readonly app: App;
    readonly pictures: readonly GalleryPicture[];
}

/**
 * Show the cards at another size, in place: the cards stay as they are, and so
 * do the scroll and the drawn pictures
 * @param page - The page's element
 * @param size - The new size
 */
function resizeCards(page: HTMLElement, size: CardSize): void {
    state = { ...state, cardSize: size };
    saveSize(size);
    showCardSize(page, size);
}

/**
 * Sort the photos another way: by Similar once its colours are in
 * @param context - The page, the app and every picture
 * @param sort - The order
 */
function resort(context: PageContext, sort: MapArtSort): void {
    const { page } = context;
    const { filter } = state;
    state = { ...state, sort };
    void loadSignaturesIfSimilar().then(() => {
        if (page.hidden || state.sort !== sort) { return; }
        drawCards(context, filter);
        page.querySelector<HTMLElement>('.map-art-sort-select')?.focus();
    });
}

/**
 * Draw the cards for a filter, at the chosen size
 * @param context - The page, the app and every picture
 * @param filter - All pictures, or those for sale
 */
function drawCards(context: PageContext, filter: PageFilter): void {
    const { page, app, pictures } = context;
    const historyUrl = configStore.get().historyUrl ?? '';
    state = { ...state, filter };
    const photos = showPhotos(pictures, state);
    const refresh = (): void => { refreshPage(page, app); };
    const editing: GroupEditContext | undefined = photos.grouped
        ? { groups: photos.groups, picked: pickedPictures, historyUrl, refresh }
        : undefined;
    const body = drawFrame(page, app, {
        filter,
        sort: state.sort,
        chooseFilter: (next) => {
            drawCards(context, next);
            focusChosen(page, 'filter');
        },
        chooseSize: (size) => { resizeCards(page, size); },
        chooseSort: (sort) => { resort(context, sort); },
        arrangeToggle: canArrange() ? arrangeToggleTemplate(page) : nothing,
        arrangeBar: arrangeBarTemplate(page, historyUrl, refresh, editing && groupBarTemplate(editing)),
    });
    if (!body) { return; }
    clearSelection();
    replaceContent(body, photos.listed.length === 0
        ? emptyTemplate(photos.empty)
        : cardsTemplate(photos.groups, cardActions(app, page, photos.listed), editing && groupActions(editing)));
    paintInView(body, photos.listed, historyUrl);
    if (editing) { attachGroupDrag(page, editing); }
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
    state = startPageState({ cardSize: savedSize(), sort: savedSort() }, state);
    const body = drawFrame(page, app);
    body?.focus();
    const { historyUrl } = configStore.get();
    if (!body || historyUrl === undefined) {
        if (body) { replaceContent(body, emptyTemplate('Map art isn\'t available here.')); }
        return;
    }
    replaceContent(body, emptyTemplate('Loading map art\u2026'));
    refreshPage(page, app, () => { page.querySelector<HTMLElement>(PAGE_BODY)?.focus(); });
}

/**
 * Load the pictures (the index as loaded, or as an arrangement changed it) and draw the cards again, with the filter shown
 * @param page - The page's element
 * @param app - The app's handlers
 * @param drawn - Called once the cards are drawn
 */
function refreshPage(page: HTMLElement, app: App, drawn?: () => void): void {
    const { historyUrl } = configStore.get();
    if (historyUrl === undefined) { return; }
    void Promise.all([loadMapArtIndex(historyUrl), loadSignaturesIfSimilar()]).then(([index]) => {
        if (page.hidden) { return; }
        if (!index) {
            const body = page.querySelector<HTMLElement>(PAGE_BODY);
            if (body) { replaceContent(body, emptyTemplate('Couldn\'t load the map art. Check your connection and try again.')); }
            return;
        }
        const trades = app.dataLoader.getAllTrades().filter(trade => !isHiddenTrade(trade));
        const pictures = buildGallery(index, trades);
        state = { ...state, count: describeCount(pictures.length) };
        drawCards({ page, app, pictures }, state.filter);
        drawn?.();
    });
}

/**
 * Show the pictures of what a trade gives in the viewer, from a trade row's
 * map art icon: a map, a bundle's maps in its order, each as the larger
 * picture it is part of. A picture the gallery doesn't list (an older index)
 * shows on its own
 * @param app - The app's handlers
 * @param item - The pictures' hashes, and the item's name for one without its own
 * @param item.hashes - The pictures' hashes, in the item's order
 * @param item.name - The item's name
 */
export function openMapArtOf(app: App, item: { readonly hashes: readonly string[]; readonly name: string }): void {
    const { historyUrl } = configStore.get();
    const page = pageElement();
    if (historyUrl === undefined || !page || item.hashes.length === 0) { return; }
    void loadMapArtIndex(historyUrl).then((index) => {
        if (!index) {
            showToast({ message: 'Couldn\u2019t load the map art. Check your connection and try again.', tone: 'alert' });
            return;
        }
        const gallery = buildGallery(index, app.dataLoader.getAllTrades().filter(trade => !isHiddenTrade(trade)));
        const pictures = photosOf(gallery, item);
        openViewer({ pictures, actions: cardActions(app, page, pictures), index: 0, arrangeable: canArrange(), paint: (canvas) => { paint(canvas, pictures, historyUrl); } });
    });
}
