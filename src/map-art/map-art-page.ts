/**
 * The Map Art view (ADR-049 section 10, ADR-058): the map art pictures
 * players sent from the game, as photos in place of the trades, like a photo
 * gallery: the pictures only, a faint tag to the trades of those for sale; a click
 * opens one large with where it hangs and who sells it (map-art-viewer.ts).
 * It follows the search: "In shops" shows the pictures the search's trades
 * sell, "All" also every other one the Buying field names (all of them
 * without a search), "Placed" those of them that hang in an item frame. It
 * also gives the Map view its Art layer (`layerMarks()`). The wiring: it loads the pictures, keeps the view's
 * state (map-art-page-state.ts) and draws it (map-art-page-view.ts, the
 * photos with map-art-cards.ts). Shown by its tab through
 * map-art-page-loader.ts; loaded on demand.
 *
 * @module map-art/map-art-page
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { App } from '../app/app.js';
import { openCartDialog } from '../app/cart-setup.js';
import { readGallerySearch } from '../app/gallery-search.js';
import { isHiddenTrade } from '../app/hidden-shops-setup.js';
import type { ModalHistory } from '../app/modal-history.js';
import { refreshCartButtonStates } from '../cart/cart-actions.js';
import type { MapArtIndex } from '../contracts/map-art-index.js';
import type { PlacedMark } from '../map/result-shops.js';
import { renderTemplate } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { configStore } from '../stores/config-store.js';
import { cartStore } from '../stores/index.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import { galleryQuestion, unsoldBlocker, type ViewShow } from '../views/gallery-filter.js';
import { canArrange } from './map-art-arrange-api.js';
import { arrangeBarTemplate, arrangeToggleTemplate, clearSelection, isArranging, isPicked, keepPicked, pickedPictures, rearrange, removeClicked, toggleSelect } from './map-art-arrange-mode.js';
import { drawInBatches, pauseBatches, redrawBatches, resumeBatches, stopBatches } from './map-art-batches-view.js';
import { type CardActions, cardsTemplate } from './map-art-cards.js';
import { loadMapArtGroups, loadMapArtIndexAndLookup, loadMapArtSignatures, loadMapArtStacks, loadMapArtTwins } from './map-art-client.js';
import { paintDifferences } from './map-art-differences-view.js';
import { attachGroupDrag, groupActions, groupBarTemplate, type GroupEditContext } from './map-art-group-edit.js';
import { firstPhotos } from './map-art-grouping.js';
import { buildGallery, type GalleryPicture, type MapArtLookup } from './map-art-index.js';
import { type CardSize, type PageState, parseCardSize, parseSort, photosOf, showPhotos, startPageState } from './map-art-page-state.js';
import { emptyTemplate, failedTemplate, frameTemplate, loadingTemplate, PAGE_BODY, type PageControls } from './map-art-page-view.js';
import { createPaintQueue } from './map-art-paint-queue.js';
import { drawPictureOnMap, paint, pictureLayerMarks } from './map-art-placed-view.js';
import { findPhotoIndex } from './map-art-reveal.js';
import { revealSavedPhoto } from './map-art-reveal-view.js';
import { countSales, pictureSearch } from './map-art-sales.js';
import type { ArtSort } from './map-art-sort.js';
import { stackBarTemplate, stackEditTemplate } from './map-art-stack-view.js';
import { stackOf } from './map-art-stacks.js';
import { closeViewer, openViewer, viewerPicture, type ViewerRequest } from './map-art-viewer.js';
import { readViewerEntry, type ViewerEntry } from './map-art-viewer-entry.js';

/** Where the card size and sort order are kept; only this lazy page reads them, so they stay out of the initial bundle's STORAGE_KEYS */
const SIZE_KEY = 'shop-trades-map-art-size';
const SORT_KEY = 'shop-trades-map-art-sort';

/** The photos' canvases not painted yet */
const UNPAINTED = 'canvas.map-art-thumb:not([data-painted="true"])';

/** Draws the pictures whose cards are in view, once; disconnected when the view hides */
let observer: IntersectionObserver | undefined;

/** Limits concurrent picture loads, yields between paints, and cancels when the view hides or redraws */
const paintQueue = createPaintQueue();

/** What the view shows: started afresh each time it shows, keeping the colours and groups loaded */
let state: PageState = startPageState({ cardSize: 'large' });

/** What the photos show, to leave them as they are when a search changes nothing in them; undefined until drawn */
let drawnKey: string | undefined;

/** The photos drawn, for the pictures of those not painted yet when the view shows again */
let drawnPhotos: readonly GalleryPicture[] = [];

/** The question the photos drawn answer (the filter and the search): a new one shows its answer from the top */
let drawnQuestion: string | undefined;

/**
 * The trades the search found: the pictures' sales in the view
 * @param app - The app's handlers
 * @returns Its trades (the hidden shops are already left out)
 */
function searchTrades(app: App): readonly Trade[] {
    return app.renderer.getResults().map(result => result.trade);
}

/**
 * Read a setting kept for this view
 * @param key - The storage key
 * @returns The stored value, or null
 */
function savedSetting(key: string): string | null | undefined {
    try {
        return localStorage.getItem(key);
    } catch {
        return undefined;
    }
}

/**
 * Keep a setting for next time
 * @param key - The storage key
 * @param value - The chosen value
 */
function saveSetting(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Private mode: it lasts this visit
    }
}

/**
 * Load the colour signatures the photos are ordered by, when they aren't in
 * yet, and the groups made by hand; the photos stay newest first without them
 * @param tell - Tell a failure (not again when only the search changed)
 */
async function loadColours(tell: boolean): Promise<void> {
    const { historyUrl } = configStore.get();
    if (historyUrl === undefined) { return; }
    // Cached once loaded; a change by hand replaces the loaded copy
    const [handGroups, handStacks] = await Promise.all([loadMapArtGroups(historyUrl), loadMapArtStacks(historyUrl)]);
    state = { ...state, handGroups, handStacks };
    if (state.signatures) { return; }
    const [signatures, twins] = await Promise.all([loadMapArtSignatures(historyUrl), loadMapArtTwins(historyUrl)]);
    state = { ...state, signatures, twins };
    if (!signatures && tell && state.sort === 'color') { showToast({ message: 'Couldn\u2019t load the colours to group by. Check your connection and try again.', tone: 'alert' }); }
}

/**
 * The page's element
 * @returns It, or undefined
 */
function pageElement(): HTMLElement | undefined {
    return document.querySelector<HTMLElement>('#map-art-page') ?? undefined;
}

/**
 * Draw a card's picture once it scrolls into view
 * @param body - The scrolling body
 * @param pictures - The shown pictures
 * @param historyUrl - The history Worker
 * @param canvases - The canvases to paint: all, or those not painted yet (the view showing again as it was left)
 */
function paintInView(body: HTMLElement, pictures: readonly GalleryPicture[], historyUrl: string, canvases = 'canvas.map-art-thumb'): void {
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting || !(entry.target instanceof HTMLCanvasElement)) { continue; }
            const canvas = entry.target;
            observer?.unobserve(canvas);
            canvas.dataset['painted'] = 'true';
            paintQueue.enqueue(
                async (signal) => { await paint(canvas, pictures, historyUrl, signal); },
                () => { canvas.dataset['painted'] = ''; },
            );
        }
    }, { rootMargin: '400px 0px' });
    for (const canvas of body.querySelectorAll(canvases)) { observer.observe(canvas); }
}

/** The bar's controls for the photos drawn last, made again for each drawing of the frame (the picks' count); undefined while loading */
let controlsOf: (() => PageControls) | undefined;

/**
 * Draw the view's frame in place (lit): the bar's controls, the body's size
 * and arrange mode, the arrange bar
 * @param page - The view's element
 * @returns The body
 */
function drawFrame(page: HTMLElement): HTMLElement | undefined {
    const unsoldOff = unsoldBlocker(readGallerySearch());
    renderTemplate(frameTemplate({ cardSize: state.cardSize, sort: state.sort, arranging: isArranging(), controls: controlsOf?.(), unsoldOff }), page);
    return page.querySelector<HTMLElement>(PAGE_BODY) ?? undefined;
}

/**
 * Show a message in the body instead of photos (loading, none, a failure)
 * @param body - The view's body
 * @param message - What it shows
 */
function showInstead(body: HTMLElement, message: TemplateResult): void {
    stopBatches();
    observer?.disconnect();
    paintQueue.cancel();
    drawnPhotos = [];
    renderTemplate(message, body);
}

/**
 * Draw the frame and the photos drawn again for a change of state: arrange mode, the picks
 * @param page - The view's element
 */
function redrawInPlace(page: HTMLElement): void {
    drawFrame(page);
    redrawBatches();
}

/** The index and its lookup, once loaded: what a photo's tag counts with */
let loadedArt: { readonly index: MapArtIndex; readonly lookup: MapArtLookup } | undefined;

/** The trades with stock that sell each picture, over every trade but the hidden shops', for the trades and index they were counted from */
let counted: { readonly trades: readonly Trade[]; readonly index: MapArtIndex; readonly counts: ReadonlyMap<string, number> } | undefined;

/**
 * How many trades with stock sell each picture, in every shop but the hidden ones: what its tag's search lists
 * @param app - The app's handlers
 * @returns The counts by picture, counted again when the trades or the index change
 */
function saleCounts(app: App): ReadonlyMap<string, number> {
    const trades = app.dataLoader.getAllTrades();
    if (!loadedArt) { return new Map(); }
    if (counted?.trades !== trades || counted.index !== loadedArt.index) {
        const gallery = buildGallery(loadedArt.index, trades.filter(trade => !isHiddenTrade(trade)), loadedArt.lookup);
        counted = { trades, index: loadedArt.index, counts: countSales(gallery) };
    }
    return counted.counts;
}

/**
 * What the photos' and the viewer's buttons do
 * @param app - The app's handlers
 * @param page - The page's element
 * @returns The actions
 */
function cardActions(app: App, page: HTMLElement): CardActions {
    const historyUrl = configStore.get().historyUrl ?? '';
    const refresh = afterChange(page, app);
    return {
        isPicked,
        showPlaces: (places, title, picture) => { app.shopMapDialog.openPlaces(places.map(({ x, y, z, world }) => ({ x, y, z, world, title, noun: ['picture', 'pictures'] as const })), (slot) => { drawPictureOnMap(slot, picture, historyUrl); }); },
        showShop: (trade) => { app.shopMapDialog.openShop(trade.x, trade.y, trade.z, trade.world); },
        salesSearch: picture => pictureSearch(picture, saleCounts(app)),
        showTrades: (search) => { app.quickSearch.showPictureTrades(search.picture); },
        isInCart: trade => cartStore.has(trade),
        addToCart: (trade: Trade) => {
            if (!cartStore.has(trade)) { cartStore.add(trade); }
            refreshCartButtonStates();
            showToast({ message: `${describeTradeLine(trade).get} is in the cart`, action: { label: 'Open cart', run: () => { openCartDialog(app, false); } } });
        },
        openDetails: (picture) => { viewer?.open({ picture: picture.hash }); },
        toggleSelect: (picture) => { toggleSelect(picture, () => { redrawInPlace(page); }); },
        rearrange: (picture) => { rearrange(picture, historyUrl, refresh); },
        removePiece: (picture, button) => { removeClicked(picture, button, { historyUrl, refresh: () => { viewer?.dismiss(); refresh(); } }); },
        stackEdit: picture => stackEditTemplate(picture, { picked: pickedPictures, historyUrl, refresh }),
    };
}

/** The key of a picture just saved in Arrange, to reveal clear of the bars once drawn */
let revealSaved: string | undefined;

/**
 * What draws the page again after a change made in arrange mode (a layout
 * saved, photos moved, a picture removed): the picks it was made with are done
 * @param page - The page's element
 * @param app - The app's handlers
 * @returns It
 */
function afterChange(page: HTMLElement, app: App): (savedKey?: string) => void {
    return (savedKey?: string) => {
        clearSelection();
        if (savedKey !== undefined) { revealSaved = savedKey; }
        refreshPage(page, app);
    };
}

/**
 * What a photo's stack holds, for the key of what the photos show
 * @param picture - The photo
 * @returns Its copies and whether it was stacked by hand; '' when not stacked
 */
function stackKey(picture: GalleryPicture): string {
    return picture.stack ? [String(picture.stack.byHand), ...picture.stack.copies.map(copy => copy.hash)].join(',') : '';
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
    saveSetting(SIZE_KEY, size);
    drawFrame(page);
}

/**
 * Show the cards in another order, keeping the choice for next time
 * @param context - The view, the app and every picture
 * @param sort - The new sort order
 */
function resortCards(context: PageContext, sort: ArtSort): void {
    state = { ...state, sort };
    saveSetting(SORT_KEY, sort);
    drawCards(context, state.filter);
}

/**
 * Consume the pending saved picture key (if any) and locate its photo in the listed gallery
 * @param listed - The photos shown on the page, in order
 * @returns The listed photo's hash (to reveal) and minimum batch count to draw
 */
function takeSavedTarget(listed: readonly GalleryPicture[]): { readonly hash: string | undefined; readonly minCount: number } {
    const target = revealSaved;
    revealSaved = undefined;
    const index = target === undefined ? -1 : findPhotoIndex(listed, target);
    return { hash: index >= 0 ? listed[index]?.hash : undefined, minCount: index >= 0 ? index + 1 : 0 };
}

/**
 * Reveal a newly saved picture clear of the bars when one was saved
 * @param page - The view's element
 * @param savedHash - The listed photo's hash to reveal, if any
 */
function revealIfSaved(page: HTMLElement, savedHash: string | undefined): void {
    if (savedHash !== undefined) { revealSavedPhoto(page, savedHash); }
}

/**
 * Draw the cards for a filter, at the chosen size
 * @param context - The view, the app and every picture
 * @param filter - Every picture seen, or those the search's shops sell
 * @param onlyIfChanged - Leave the photos as they are when they would show the same (a search that changes nothing in them)
 * @returns Whether they were drawn
 */
function drawCards(context: PageContext, filter: ViewShow, onlyIfChanged = false): boolean {
    const { page, app, pictures } = context;
    const historyUrl = configStore.get().historyUrl ?? '';
    state = { ...state, filter };
    const search = readGallerySearch();
    const photos = showPhotos(pictures, state, search);
    // What the photos show: the size, arrange mode and picks change in place, without drawing them again
    const key = JSON.stringify([filter, state.sort, photos.counts, photos.empty, photos.grouped, photos.groups.map(group => [group.id, group.photos.map(picture => [picture.hash, picture.sales.length, stackKey(picture)])])]);
    if (onlyIfChanged && key === drawnKey) { return false; }
    drawnKey = key;
    const refresh = afterChange(page, app);
    const redraw = (): void => { redrawInPlace(page); };
    const editing: GroupEditContext | undefined = photos.grouped
        ? { groups: photos.groups, picked: pickedPictures, historyUrl, refresh }
        : undefined;
    keepPicked(photos.listed);
    // The same question drawn again (new shop data, an arrangement) keeps the player's place; a new one starts at the top
    const question = JSON.stringify([state.sort, galleryQuestion(filter, search)]);
    const asked = drawnQuestion !== undefined && question !== drawnQuestion;
    drawnQuestion = question;
    controlsOf = () => ({
        filter,
        counts: photos.counts,
        chooseFilter: (next) => { drawCards(context, next); },
        chooseSort: (sort) => { resortCards(context, sort); },
        chooseSize: (size) => { resizeCards(page, size); },
        arrangeToggle: canArrange() ? arrangeToggleTemplate(redraw) : nothing,
        arrangeBar: arrangeBarTemplate(redraw, historyUrl, refresh, html`${stackBarTemplate({ picked: pickedPictures, historyUrl, refresh })}${editing ? groupBarTemplate(editing) : nothing}`),
    });
    const body = drawFrame(page);
    if (!body) { return false; }
    const saved = takeSavedTarget(photos.listed);
    if (photos.listed.length === 0) {
        showInstead(body, emptyTemplate(photos.empty));
    } else {
        paintQueue.cancel();
        drawnPhotos = photos.listed;
        const actions = cardActions(app, page);
        const groupEdit = editing && groupActions(editing);
        // A batch at a time; lit keeps each photo drawn before, its canvas painted, and adds the new ones
        drawInBatches(body, photos.listed.length, (count, more) => {
            renderTemplate(cardsTemplate(firstPhotos(photos.groups, count), actions, groupEdit, more), body);
            paintInView(body, photos.listed, historyUrl, UNPAINTED);
        }, !asked, saved.minCount);
    }
    if (asked) { globalThis.scrollTo(0, 0); } else { revealIfSaved(page, saved.hash); }
    if (editing) { attachGroupDrag(page, editing); }
    return true;
}

/**
 * Hide the view: another one shows, and a picture open large closes with it
 * (Back from a picture opened on the Map view returns to the map)
 */
export function hideMapArtPage(): void {
    const page = pageElement();
    if (!page || page.hidden) { return; }
    closeViewer();
    observer?.disconnect();
    paintQueue.cancel();
    pauseBatches();
    page.hidden = true;
}

/**
 * Show the Map Art view in place of the trades and load its pictures
 * @param app - The app's handlers: the search's trades, the cart and the shop map
 */
export function showMapArtPage(app: App): void {
    const page = pageElement();
    if (!page) { return; }
    page.hidden = false;
    const { historyUrl } = configStore.get();
    const drawn = page.querySelector<HTMLElement>(PAGE_BODY);
    if (drawnKey !== undefined && drawn && historyUrl !== undefined) {
        // As it was left (Back from a picture's trades returns to it): the search's check follows when the page is idle
        paintInView(drawn, drawnPhotos, historyUrl, UNPAINTED);
        resumeBatches(drawn);
        // The viewer's entry (Back from a picture's trades, Forward to one pressed on the map) opens it again
        if (revealing !== undefined) { showViewerEntry(app, { picture: revealing }); }
        return;
    }
    // Shown first from the Map view, the filter is already the layer's
    const filter = revealing === undefined ? undefined : state.filter;
    state = startPageState({ cardSize: parseCardSize(savedSetting(SIZE_KEY)), sort: parseSort(savedSetting(SORT_KEY)) }, state);
    if (filter) { state = { ...state, filter }; }
    controlsOf = undefined;
    const body = drawFrame(page);
    if (!body || historyUrl === undefined) {
        if (body) { showInstead(body, emptyTemplate('Map art isn\'t available here.')); }
        return;
    }
    showInstead(body, loadingTemplate());
    refreshPage(page, app);
}

/**
 * The search ran again: show what it finds now
 * @param app - The app's handlers
 */
export function followSearch(app: App): void {
    const page = pageElement();
    if (!page || page.hidden || drawnKey === undefined) { return; }
    // The photos are left as they are when they would show the same; drawn again, each photo shown before stays
    refreshPage(page, app, true);
}

/**
 * Load the pictures (the index as loaded, or as an arrangement changed it)
 * and draw the cards again for the search, with the filter shown
 * @param page - The view's element
 * @param app - The app's handlers
 * @param onlyIfChanged - Leave the photos as they are when they would show the same (the search ran again)
 */
function refreshPage(page: HTMLElement, app: App, onlyIfChanged = false): void {
    const { historyUrl } = configStore.get();
    if (historyUrl === undefined) { return; }
    // The colours load alongside the index: the photos are drawn once, in their groups
    void Promise.all([loadMapArtIndexAndLookup(historyUrl), loadColours(!onlyIfChanged)]).then(([loaded]) => {
        if (page.hidden) { return; }
        if (!loaded) {
            const body = page.querySelector<HTMLElement>(PAGE_BODY);
            const retry = (): void => {
                if (body) { showInstead(body, loadingTemplate()); }
                refreshPage(page, app);
            };
            if (body) { showInstead(body, failedTemplate(retry)); }
            return;
        }
        loadedArt = loaded;
        drawCards({ page, app, pictures: buildGallery(loaded.index, searchTrades(app), loaded.lookup) }, state.filter, onlyIfChanged);
        openRevealed(app);
    });
}

/**
 * The Map view's Art layer: the pictures the view shows for the search with
 * the same choice, at the search's shops that sell them, where they hang, or both
 * @param app - The app's handlers: the search's trades
 * @param show - In shops, Placed or All
 * @returns The marks, once the pictures are in; rejects when they can't be had
 */
export async function layerMarks(app: App, show: ViewShow): Promise<readonly PlacedMark[]> {
    const { historyUrl } = configStore.get();
    const loaded = historyUrl === undefined ? undefined : await loadMapArtIndexAndLookup(historyUrl);
    if (!loaded || historyUrl === undefined) { throw new Error('The map art couldn\u2019t be loaded'); }
    const open = (picture: GalleryPicture): void => { showFromMap(app, picture.hash, show); };
    const pictures = buildGallery(loaded.index, searchTrades(app), loaded.lookup);
    return pictureLayerMarks(pictures, { show, search: readGallerySearch() }, { historyUrl, open });
}

/** The picture the viewer's history entry shows in this view, to open once the photos show it */
let revealing: string | undefined;

/** The viewer's history entries (map-art-page-loader.ts keeps them) */
let viewer: ModalHistory<ViewerEntry> | undefined;

/**
 * Take the viewer's history entries: the viewer opens through them, so Back closes it and Forward opens it again
 * @param entries - The viewer's entries
 */
export function connectViewer(entries: ModalHistory<ViewerEntry>): void {
    viewer = entries;
}

/**
 * Show a picture pressed on the Map view in this view, large in the viewer,
 * the view's filter on the layer's choice, which shows it: one step, so one
 * Back or one Escape returns to the map as it was left
 * @param app - The app's handlers
 * @param hash - The picture's hash, or a piece's key
 * @param filter - The layer's choice
 */
function showFromMap(app: App, hash: string, filter: ViewShow): void {
    state = { ...state, filter };
    app.views.show('map-art');
    viewer?.open({ picture: hash, show: filter }, true);
}

/**
 * What the viewer shows and does for photos
 * @param app - The app's handlers
 * @param page - The page's element
 * @param listed - The photos ‹ › go through
 * @param picture - The one shown
 * @returns The viewer's request
 */
function viewerRequest(app: App, page: HTMLElement, listed: readonly GalleryPicture[], picture: GalleryPicture | undefined): ViewerRequest {
    const historyUrl = configStore.get().historyUrl ?? '';
    // A copy behind a stack opens as its stack, at that copy
    const shownHash = picture?.hash;
    const front = listed.find(photo => stackOf(photo).some(({ hash }) => hash === shownHash));
    const everyPhoto = listed.flatMap(photo => stackOf(photo));
    return {
        actions: cardActions(app, page),
        pictures: listed,
        index: front ? Math.max(0, listed.indexOf(front)) : 0,
        copy: front ? Math.max(0, stackOf(front).findIndex(({ hash }) => hash === shownHash)) : 0,
        arrangeable: canArrange(),
        paint: canvas => paint(canvas, everyPhoto, historyUrl),
        paintMarked: (canvas, shown, others) => paintDifferences(canvas, { shown, others }, historyUrl),
        dismiss: () => { viewer?.dismiss(); },
        moved: (shown) => {
            const entry = readViewerEntry(history.state);
            if (entry) { viewer?.note({ ...entry, picture: shown.hash }); }
        },
    };
}

/**
 * Open the picture the viewer's entry shows in this view, once the photos show it (drawn again with the entry's filter when they don't)
 * @param app - The app's handlers
 */
function openRevealed(app: App): void {
    const page = pageElement();
    if (!page || page.hidden || drawnKey === undefined || revealing === undefined) { return; }
    const shown = revealing;
    const picture = drawnPhotos.flatMap(photo => stackOf(photo)).find(photo => photo.hash === shown);
    revealing = undefined;
    if (picture) { openViewer(viewerRequest(app, page, drawnPhotos, picture)); }
}

/**
 * Open the viewer as its history entry says (opened, Back or Forward to it, a
 * reload): the pictures of an item (a trade row's map art icon: a map, a
 * bundle's maps in its order, each as the larger picture it is part of; one
 * the gallery doesn't list shows on its own), or a photo of this view, once it shows
 * @param app - The app's handlers
 * @param entry - What the entry says the viewer shows
 */
export function showViewerEntry(app: App, entry: ViewerEntry): void {
    if (viewerPicture() === entry.picture) { return; }
    if (entry.of) {
        openPicturesOf(app, entry.of, entry.picture);
        return;
    }
    revealing = entry.picture;
    if (entry.show) { state = { ...state, filter: entry.show }; }
    const page = pageElement();
    if (!page || page.hidden || drawnKey === undefined) { return; }
    if (drawnPhotos.some(photo => stackOf(photo).some(({ hash }) => hash === entry.picture))) {
        openRevealed(app);
    } else {
        refreshPage(page, app, true);
    }
}

/**
 * The viewer's entry ended: it closes, and a photo waiting to open no longer does
 */
export function hideViewer(): void {
    revealing = undefined;
    closeViewer();
}

/**
 * Show the pictures of an item in the viewer
 * @param app - The app's handlers
 * @param item - The pictures' hashes, in the item's order, and the item's name for one without its own
 * @param item.hashes - The pictures' hashes, in the item's order
 * @param item.name - The item's name
 * @param shown - The picture shown (the first when the item's photos don't hold it)
 */
function openPicturesOf(app: App, item: { readonly hashes: readonly string[]; readonly name: string }, shown: string): void {
    const { historyUrl } = configStore.get();
    const page = pageElement();
    if (historyUrl === undefined || !page || item.hashes.length === 0) { return; }
    void loadMapArtIndexAndLookup(historyUrl).then((loaded) => {
        if (!loaded) {
            showToast({ message: 'Couldn\u2019t load the map art. Check your connection and try again.', tone: 'alert' });
            // The entry can't show it: it is left
            viewer?.dismiss();
            return;
        }
        // The entry ended while the index loaded
        if (readViewerEntry(history.state)?.picture !== shown) { return; }
        loadedArt = loaded;
        const gallery = buildGallery(loaded.index, app.dataLoader.getAllTrades().filter(trade => !isHiddenTrade(trade)), loaded.lookup);
        const pictures = photosOf(gallery, item);
        openViewer(viewerRequest(app, page, pictures, pictures.find(picture => picture.hash === shown)));
    });
}