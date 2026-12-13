/**
 * The Map Art page (ADR-049 section 10): every map art picture players sent
 * from the game, as photos over the trades (which stay as they were, inert,
 * underneath), like a photo gallery: the pictures only, a faint cart button on
 * those for sale; a click opens one large with where it hangs and who sells it
 * (map-art-viewer.ts). Opened at `#map-art` by map-art-rows.ts; loaded on demand.
 *
 * @module map-art/map-art-page
 */

import { html, nothing, type TemplateResult } from 'lit-html';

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
import { canArrange } from './map-art-arrange-api.js';
import { arrangeBarTemplate, arrangeToggleTemplate, clearSelection, isArranging, pickedPictures, rearrange, removeClicked, toggleSelect } from './map-art-arrange-mode.js';
import { type CardActions, cardsTemplate } from './map-art-cards.js';
import { loadMapArtGroups, loadMapArtIndex, loadMapArtSignatures, loadMapPicture } from './map-art-client.js';
import { attachGroupDrag, groupActions, groupBarTemplate,type GroupEditContext } from './map-art-group-edit.js';
import { buildGallery, type GalleryPicture } from './map-art-index.js';
import type { MapSignature } from './map-art-signature.js';
import { groupPictures, type HandGroups, type MapArtSort } from './map-art-sort.js';
import { savedSort, sortMenuTemplate } from './map-art-sort-menu.js';
import { paintMapPicture, paintPiece } from './map-art-view.js';
import { closeViewer, openViewer } from './map-art-viewer.js';

/** Which pictures the page shows */
type PageFilter = 'all' | 'sale';

/** How large the photos are: the height of their rows */
type CardSize = 'small' | 'medium' | 'large';

const FILTERS: readonly { readonly value: PageFilter; readonly label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'sale', label: 'For sale' },
];

const SIZES: readonly { readonly value: CardSize; readonly label: string; readonly name: string }[] = [
    { value: 'small', label: 'S', name: 'Small photos' },
    { value: 'medium', label: 'M', name: 'Medium photos' },
    { value: 'large', label: 'L', name: 'Large photos' },
];

/** Where the card size is kept; only this lazy page reads it, so it stays out of the initial bundle's STORAGE_KEYS */
const SIZE_KEY = 'shop-trades-map-art-size';

/** The page's scrolling body, which holds the cards */
const BODY = '.map-art-page-body';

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

/** The card size: the player's last choice, read when the page shows */
let cardSize: CardSize = 'large';

/** The order of the photos: the player's last choice, read when the page shows */
let currentSort: MapArtSort = 'newest';

/** The maps' colour signatures, loaded the first time the photos are sorted by Similar */
let signatures: ReadonlyMap<string, MapSignature> | undefined;

/** The groups trusted players made by hand, loaded with the signatures and again after each change */
let handGroups: HandGroups | undefined;

/** The filter shown, kept when the cards are drawn again after an arrangement */
let currentFilter: PageFilter = 'all';

/**
 * The card size the player chose last time
 * @returns It, large at first
 */
function savedSize(): CardSize {
    try {
        return SIZES.find(({ value }) => value === localStorage.getItem(SIZE_KEY))?.value ?? 'large';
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
    if (currentSort !== 'similar' || historyUrl === undefined) { return; }
    // Cached once loaded; a change by hand replaces the loaded copy
    handGroups = await loadMapArtGroups(historyUrl);
    if (signatures) { return; }
    signatures = await loadMapArtSignatures(historyUrl);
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

/** A segmented control's options */
interface Segments<T extends string> {
    readonly label: string;
    readonly options: readonly { readonly value: T; readonly label: string; readonly name?: string }[];
    readonly current: T;
    readonly choose: (value: T) => void;
}

/**
 * A segmented control: one option chosen, the arrow keys move along
 * @param segments - Its label, options, the chosen one and how to choose another
 * @returns Template
 */
function segmentedTemplate<T extends string>(segments: Segments<T>): TemplateResult {
    const { label, options, current, choose } = segments;
    const onKey = (event: KeyboardEvent): void => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (step === undefined || !(event.currentTarget instanceof HTMLElement)) { return; }
        event.preventDefault();
        // The chosen option as the control shows it now (a size changes in place)
        const radios = [...event.currentTarget.querySelectorAll('[role="radio"]')];
        const index = radios.findIndex(radio => radio.getAttribute('aria-checked') === 'true');
        const next = options[(index + step + options.length) % options.length];
        if (next) { choose(next.value); }
    };
    return html`<div class="dialog-segmented" role="radiogroup" aria-label=${label} @keydown=${onKey}>
        ${options.map(option => html`<button type="button" role="radio" class="dialog-segment"
            aria-checked=${option.value === current ? 'true' : 'false'} tabindex=${option.value === current ? '0' : '-1'}
            aria-label=${option.name ?? nothing} title=${option.name ?? nothing}
            @click=${() => { choose(option.value); }}>${option.label}</button>`)}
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

/** What the bar's controls do */
interface PageView {
    readonly filter: PageFilter;
    readonly chooseFilter: (filter: PageFilter) => void;
    readonly chooseSize: (size: CardSize) => void;
    readonly chooseSort: (sort: MapArtSort) => void;
    /** Sorted by Similar: editing its groups by hand */
    readonly groups?: GroupEditContext | undefined;
}

/**
 * Draw the page's frame: its bar (back, title, filter, card size, cart) and a scrolling body
 * @param page - The page's element
 * @param app - The app's handlers
 * @param view - The filter and what the controls do, once the pictures are in
 * @returns The body
 */
function drawFrame(page: HTMLElement, app: App, view?: PageView): HTMLElement | undefined {
    const controls = view
        ? html`${segmentedTemplate({ label: 'Show', options: FILTERS, current: view.filter, choose: view.chooseFilter })}
            ${sortMenuTemplate(currentSort, view.chooseSort)}
            ${segmentedTemplate({ label: 'Photo size', options: SIZES, current: cardSize, choose: view.chooseSize })}`
        : nothing;
    replaceContent(page, html`<header class="map-art-page-bar">
            <button type="button" class="icon-button map-art-back" title="Back to the trades (Esc)" aria-label="Back to the trades" @click=${() => { leave(); }}>${icon('close')}</button>
            <h1 id="map-art-page-title" class="map-art-page-title">Map Art<span class="map-art-page-count">${count}</span></h1>
            ${controls}
            ${view && canArrange() ? arrangeToggleTemplate(page) : nothing}
            <button type="button" class="icon-button map-art-cart" title="Shopping cart" aria-label="Open shopping cart" @click=${() => { openCartDialog(app, true); }}>${icon('cart')}</button>
        </header>
        <div class="map-art-page-body" tabindex="-1" data-size=${cardSize} data-arranging=${String(isArranging())}></div>
        ${view ? arrangeBarTemplate(page, configStore.get().historyUrl ?? '', () => { refreshPage(page, app); }, view.groups && groupBarTemplate(view.groups)) : nothing}`);
    return page.querySelector<HTMLElement>(BODY) ?? undefined;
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
 * Give the focus back to a segmented control's chosen option after drawing
 * @param page - The page's element
 * @param group - The control's label
 */
function focusChosen(page: HTMLElement, group: string): void {
    page.querySelector<HTMLElement>(`[aria-label="${group}"] .dialog-segment[aria-checked="true"]`)?.focus();
}

/**
 * Show the cards at another size, in place: the cards stay as they are, and so
 * do the scroll and the drawn pictures
 * @param page - The page's element
 * @param size - The new size
 */
function resizeCards(page: HTMLElement, size: CardSize): void {
    cardSize = size;
    saveSize(size);
    page.querySelector<HTMLElement>(BODY)?.setAttribute('data-size', size);
    const radios = page.querySelectorAll(':scope [aria-label="Photo size"] [role="radio"]');
    for (const [index, radio] of [...radios].entries()) {
        const chosen = SIZES[index]?.value === size;
        radio.setAttribute('aria-checked', String(chosen));
        radio.setAttribute('tabindex', chosen ? '0' : '-1');
    }
    focusChosen(page, 'Photo size');
}

/**
 * Draw the cards for a filter, at the chosen size
 * @param context - The page, the app and every picture
 * @param filter - All pictures, or those for sale
 */
function drawCards(context: PageContext, filter: PageFilter): void {
    const { page, app, pictures } = context;
    const historyUrl = configStore.get().historyUrl ?? '';
    const shown = filter === 'sale' ? pictures.filter(picture => picture.sales.length > 0) : pictures;
    const groups = groupPictures(shown, currentSort, { signatures, handGroups });
    const grouped = currentSort === 'similar' && signatures !== undefined;
    const editing: GroupEditContext | undefined = grouped
        ? { groups, historyUrl, picked: pickedPictures, refresh: () => { refreshPage(page, app); } }
        : undefined;
    const view: PageView = {
        filter,
        groups: editing,
        chooseFilter: (next) => {
            drawCards(context, next);
            focusChosen(page, 'Show');
        },
        chooseSize: (size) => { resizeCards(page, size); },
        chooseSort: (sort) => {
            currentSort = sort;
            void loadSignaturesIfSimilar().then(() => {
                if (page.hidden || currentSort !== sort) { return; }
                drawCards(context, filter);
                page.querySelector<HTMLElement>('.map-art-sort-select')?.focus();
            });
        },
    };
    const body = drawFrame(page, app, view);
    if (!body) { return; }
    const listed = groups.flatMap(group => group.photos);
    const empty = filter === 'sale' ? 'None of these pictures is for sale in a shop right now.' : 'No map art yet.';
    clearSelection();
    currentFilter = filter;
    replaceContent(body, listed.length === 0 ? emptyTemplate(empty) : cardsTemplate(groups, cardActions(app, page, listed), editing && groupActions(editing)));
    paintInView(body, listed, historyUrl);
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
    count = '';
    cardSize = savedSize();
    currentSort = savedSort();
    const body = drawFrame(page, app);
    body?.focus();
    const { historyUrl } = configStore.get();
    if (!body || historyUrl === undefined) {
        if (body) { replaceContent(body, emptyTemplate('Map art isn\'t available here.')); }
        return;
    }
    replaceContent(body, emptyTemplate('Loading map art\u2026'));
    currentFilter = 'all';
    refreshPage(page, app, () => { page.querySelector<HTMLElement>(BODY)?.focus(); });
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
            const body = page.querySelector<HTMLElement>(BODY);
            if (body) { replaceContent(body, emptyTemplate('Couldn\'t load the map art. Check your connection and try again.')); }
            return;
        }
        const trades = app.dataLoader.getAllTrades().filter(trade => !isHiddenTrade(trade));
        const pictures = buildGallery(index, trades);
        count = `${String(pictures.length)} picture${pictures.length === 1 ? '' : 's'} seen in the game`;
        drawCards({ page, app, pictures }, currentFilter);
        drawn?.();
    });
}

/**
 * Whether a photo is a picture or holds it, as a larger picture
 * @param picture - The photo
 * @param hash - The picture's hash
 * @returns True when it is or holds it
 */
function holds(picture: GalleryPicture, hash: string): boolean {
    return picture.hash === hash || (picture.piece?.cells.some(cell => cell?.hash === hash) ?? false);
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
        const pictures = [...new Set(item.hashes.map(hash => gallery.find(picture => holds(picture, hash))
            ?? { hash, name: item.name, places: [], at: 0, first: 0, sales: [] }))];
        const historyBase = historyUrl;
        openViewer({ pictures, actions: cardActions(app, page, pictures), index: 0, arrangeable: canArrange(), paint: (canvas) => { paint(canvas, pictures, historyBase); } });
    });
}