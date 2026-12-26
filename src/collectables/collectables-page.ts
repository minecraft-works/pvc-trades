/**
 * The Collectables view (ADR-057, ADR-058): the server's own items found in
 * the shop data and seen by players' game mods (`GET /collectables`), in place
 * of the trades, each card drawn like the game's tooltip with the item as the
 * inventory shows it, its textures fetched from Mojang's jar once its card
 * scrolls into view. It follows the search, pills and all: "In shops" shows
 * the collectables the search's trades sell (or take), "All" also every
 * other one its Buying side names (all of them without a search), and
 * "Placed" those of them players saw in an item frame or display. It also
 * gives the Map view its Collectables layer (`layerMarks()`): the same items,
 * drawn as themselves where they are. Shown by its tab through
 * collectables-page-loader.ts; loaded on demand.
 *
 * @module collectables/collectables-page
 */

import { html } from 'lit-html';

import type { App } from '../app/app.js';
import { readGallerySearch } from '../app/gallery-search.js';
import { isHiddenTrade } from '../app/hidden-shops-setup.js';
import { isPotionType, SERVER_ITEM_RULES } from '../contracts/collectables.js';
import { LoadCache } from '../load-cache.js';
import type { PlacedMark } from '../map/result-shops.js';
import { renderTemplate, replaceContent } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { isScopeActive } from '../search/scope.js';
import { configStore } from '../stores/config-store.js';
import type { Item, Trade } from '../types.js';
import { galleryQuestion, type GallerySearch, layerSpots, unsoldBlocker, type ViewShow } from '../views/gallery-filter.js';
import { type Collectable, findCollectables } from './collectable-items.js';
import { loadRestore, loadSeen } from './collectable-sources-loader.js';
import { groupCollectables, type InShops, inShopsOf, layerCollectables, type PageState, showCollectables, START_STATE } from './collectables-page-state.js';
import { barTemplate, type CardActions, emptyTemplate, frameTemplate, ICON_SLOT, listTemplate, loadingTemplate, PAGE_BODY } from './collectables-page-view.js';
import { type DrawnIcon, iconTemplate } from './item-icon-view.js';
import { potionTint } from './potion-effects.js';
import { glintTexture, itemIcon, parseTextureIndex, type TextureIndex, type TextureSource } from './texture-index.js';
import { loadTexture } from './texture-loader.js';

/** The texture index, loaded once (a failure is tried again the next time the view asks); without it the cards show letters */
const textureIndex = new LoadCache<TextureIndex>();

/** The texture index's key in its cache: there is one */
const TEXTURE_INDEX = 'item-textures.json';

/** Draws the pictures of the cards in view; disconnected when the view hides */
let observer: IntersectionObserver | undefined;

let state: PageState = START_STATE;

/** Every collectable, found when the view shows, with all the shops' trades */
let all: readonly Collectable[] = [];

/** The keys of the collectables the search's trades sell, and of those they take */
let inShops: InShops = { sold: new Set(), wanted: new Set() };

/** Gives mapped items their game type and name back, once the rules are in */
let restoreItem: ((item: Item) => Item) | undefined;

/** What players' game mods saw, once loaded */
let seenItems: Awaited<ReturnType<typeof loadSeen>> = [];

/** What the list shows, to leave it as it is when a search changes nothing in it */
let drawnKey: string | undefined;

/** The view showed again as it was left: the next search's check finds the collectables again (a shop hidden since) */
let shownAgain = false;

/** The shops' trades the collectables were found in: new shop data finds them again */
let foundIn: readonly Trade[] | undefined;

/** The question the list drawn answers (the filter and the search): a new one shows its answer from the top */
let drawnQuestion: string | undefined;

/** The item to bring in front of the player once the view shows (pressed on the Map view), until the search's check is done */
let revealing: string | undefined;

/** Marks an item brought in front of the player: it lights up a moment */
const FOUND = 'collectable--found';

/**
 * Fetch the texture index
 * @returns It, or undefined when it can't be had
 */
async function fetchIndex(): Promise<TextureIndex | undefined> {
    try {
        const response = await fetch(`${import.meta.env.BASE_URL}item-textures.json`);
        return response.ok ? parseTextureIndex(await response.json()) : undefined;
    } catch {
        return undefined;
    }
}

/**
 * The texture index, fetched once next to the config; a failure is told, and
 * tried again the next time the view or a map asks for it
 * @returns It, or undefined
 */
async function loadIndex(): Promise<TextureIndex | undefined> {
    const loaded = textureIndex.loaded(TEXTURE_INDEX);
    const index = await textureIndex.load(TEXTURE_INDEX, fetchIndex);
    // Told by the load that failed, not by every card waiting for it
    if (!index && loaded === undefined) { showToast({ message: 'Couldn\u2019t load the item pictures. The collectables show without them.', tone: 'alert' }); }
    return index;
}

/**
 * The view's element
 * @returns It, or undefined
 */
function pageElement(): HTMLElement | undefined {
    return document.querySelector<HTMLElement>('#collectables-page') ?? undefined;
}

/**
 * Which collectables the search's trades sell and take
 * @param app - The app's handlers
 * @returns Their keys
 */
function findInShops(app: App): InShops {
    const trades = app.renderer.getResults().map(result => result.trade);
    return inShopsOf(findCollectables(trades, restoreItem ? { restore: restoreItem } : {}));
}

/**
 * Load an item's textures
 * @param index - The texture index
 * @param collectable - The collectable
 * @returns Its icon, loaded, or undefined when the index can't draw it or a texture can't be had
 */
async function drawnIcon(index: TextureIndex, collectable: Collectable): Promise<DrawnIcon | undefined> {
    const { item } = collectable;
    const icon = itemIcon(index, item.type);
    if (!icon) { return undefined; }
    const enchanted = Object.keys(item.enchant ?? {}).length > 0;
    const glintSource = enchanted ? glintTexture(index) : undefined;
    const load = async (source: TextureSource | undefined): Promise<string | undefined> => (source ? loadTexture(index.jar, source) : undefined);
    const glint = await load(glintSource);
    if (icon.kind === 'cube') {
        const [top, left, right] = await Promise.all(icon.faces.map(async face => load(face)));
        return top && left && right ? { kind: 'cube', faces: [top, left, right], glint } : undefined;
    }
    const layers = await Promise.all(icon.layers.map(async layer => load(layer)));
    const loaded = layers.filter(layer => layer !== undefined);
    const tint = isPotionType(item.type) ? potionTint(collectable.effects, collectable.color) : undefined;
    return loaded.length === layers.length ? { kind: 'flat', layers: loaded, glint, tint } : undefined;
}

/**
 * Draw a card's item once it is in view: its letter at once, its picture once its textures are in
 * @param slot - The card's picture slot
 * @param index - The texture index
 */
function drawSlot(slot: HTMLElement, index: TextureIndex | undefined): void {
    const key = slot.dataset['key'];
    const collectable = all.find(entry => entry.key === key);
    if (!collectable) { return; }
    renderTemplate(iconTemplate(undefined, collectable.name), slot);
    if (!index) { return; }
    void drawnIcon(index, collectable).then((icon) => {
        // The card may show another item by now
        if (icon && slot.dataset['key'] === key) {
            renderTemplate(iconTemplate(icon, collectable.name), slot);
            slot.dataset['drawn'] = 'true';
        }
    });
}

/**
 * Draw an item on the map: its letter at once, its picture once its textures are in
 * @param slot - Its tile on the map
 * @param collectable - The item
 */
function drawOnMap(slot: HTMLElement, collectable: Collectable): void {
    renderTemplate(html`<span class="item-icon">${iconTemplate(undefined, collectable.name)}</span>`, slot);
    void loadIndex().then(async index => (index ? drawnIcon(index, collectable) : undefined)).then((icon) => {
        if (icon) { renderTemplate(html`<span class="item-icon">${iconTemplate(icon, collectable.name)}</span>`, slot); }
    });
}

/**
 * Bring an item's tile in front of the player: scrolled to the middle, lit up a moment, its pin focused (back to the map)
 * @param page - The view's element
 * @param key - The item's key
 */
function reveal(page: HTMLElement, key: string): void {
    const card = page.querySelector(`.item-icon[data-key="${CSS.escape(key)}"]`)?.closest<HTMLElement>('.collectable');
    if (!card) { return; }
    card.scrollIntoView({ block: 'center', behavior: 'instant' });
    card.classList.remove(FOUND);
    // A new frame: the light comes on again for an item found twice in a row
    requestAnimationFrame(() => { card.classList.add(FOUND); });
    card.querySelector<HTMLElement>('.collectable-place-button')?.focus({ preventScroll: true });
}

/**
 * Show an item pressed on the Map view in this view, in front of the player,
 * with the view's filter on the layer's choice, which shows it
 * @param app - The app's handlers
 * @param key - The item's key
 * @param show - The layer's choice
 */
function showFromMap(app: App, key: string, show: ViewShow): void {
    revealing = key;
    state = { ...state, show };
    app.views.show('collectables');
    // After the view's own scroll place is put back
    requestAnimationFrame(() => {
        const page = pageElement();
        if (page && !page.hidden) { reveal(page, key); }
    });
}

/**
 * The Map view's Collectables layer: what the view shows for the search with
 * the same choice, each item at the search's shops that trade it, where
 * players placed it, or both, drawn as itself
 * @param app - The app's handlers: the search's trades
 * @param show - In shops, Placed or All
 * @returns The marks, once the collectables' sources are in
 */
export async function layerMarks(app: App, show: ViewShow): Promise<readonly PlacedMark[]> {
    const [restore, seen] = await Promise.all([loadRestore(), loadSeen(configStore.get().historyUrl)]);
    // Found again each time, as the view does when it shows: a shop hidden since leaves them out
    const trades = app.dataLoader.getAllTrades().filter(trade => !isHiddenTrade(trade));
    const everything = findCollectables(trades, { restore, seen, known: SERVER_ITEM_RULES.RARE_TYPES });
    const inSearch = findCollectables(app.renderer.getResults().map(result => result.trade), { restore });
    return layerCollectables(everything, inSearch, show, readGallerySearch()).flatMap(({ collectable, item }) => layerSpots(item, show).map(spot => ({
        ...spot,
        key: `item:${spot.key}`,
        title: collectable.name,
        draw: (slot: HTMLElement) => { drawOnMap(slot, collectable); },
        open: () => { showFromMap(app, collectable.key, show); },
    })));
}

/**
 * Draw the pictures of the cards in view
 * @param body - The body that holds the cards
 * @param index - The texture index
 * @param slots - The slots to draw: all, or those not drawn yet (the view showing again as it was left)
 */
function drawInView(body: HTMLElement, index: TextureIndex | undefined, slots = ICON_SLOT): void {
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) { continue; }
            observer?.unobserve(entry.target);
            drawSlot(entry.target, index);
        }
    }, { rootMargin: '400px 0px' });
    for (const slot of body.querySelectorAll(slots)) { observer.observe(slot); }
}

/**
 * What the cards' buttons do
 * @param app - The app's handlers
 * @returns The actions
 */
function cardActions(app: App): CardActions {
    return {
        showTrades: ({ tradeSearch }) => {
            if (tradeSearch) { app.quickSearch.showItemTrades(tradeSearch.side, tradeSearch.name); }
        },
        showPlaces: (collectable) => {
            const title = collectable.name;
            app.shopMapDialog.openPlaces(collectable.places.map(({ x, y, z, world }) => ({ x, y, z, world, title })), (slot) => { drawOnMap(slot, collectable); });
        },
    };
}

/**
 * Draw the bar and the cards for the view's state and the search
 * @param page - The view's element
 * @param app - The app's handlers
 * @param index - The texture index
 * @param onlyIfChanged - Leave the list as it is when it would show the same (a search that changes nothing in it)
 * @returns Whether it was drawn
 */
function draw(page: HTMLElement, app: App, index: TextureIndex | undefined, onlyIfChanged = false): boolean {
    const search = readGallerySearch();
    const unsoldOff = unsoldBlocker(search);
    const found = showCollectables(all, inShops, state.show, search);
    const groups = groupCollectables(found);
    const bar = page.querySelector<HTMLElement>('.collectables-page-bar');
    const body = page.querySelector<HTMLElement>(PAGE_BODY);
    if (!bar || !body) { return false; }
    const counts = {
        shops: showCollectables(all, inShops, 'shops', search).length,
        placed: showCollectables(all, inShops, 'placed', search).length,
        all: showCollectables(all, inShops, 'all', search).length,
    };
    const key = JSON.stringify([state, unsoldOff ?? '', counts, all.length, groups.map(group => [group.label, group.items.map(item => [item.key, item.tradeSearch?.count])])]);
    if (onlyIfChanged && key === drawnKey) { return false; }
    drawnKey = key;
    const redraw = (next: PageState): void => {
        state = next;
        draw(page, app, index);
    };
    renderTemplate(barTemplate({
        chooseShow: (show) => { redraw({ ...state, show }); },

        counts,
        state,
        unsoldOff,
    }), bar);
    // Lit keeps each item drawn before, its picture in; only new ones are drawn when they scroll into view
    renderTemplate(found.length === 0 ? emptyTemplate(describeEmpty(search)) : listTemplate(groups, cardActions(app)), body);
    drawInView(body, index, `${ICON_SLOT}:not([data-drawn])`);
    // The same question drawn again (new shop data, the view shown again) keeps the player's place; a new one starts at the top
    const question = galleryQuestion(state.show, search);
    if (drawnQuestion !== undefined && question !== drawnQuestion) { globalThis.scrollTo(0, 0); }
    drawnQuestion = question;
    return true;
}

/**
 * What the view says when it lists none
 * @param search - The search
 * @returns The text
 */
function describeEmpty(search: GallerySearch): string {
    if (all.length === 0) { return 'No collectables in the shops right now.'; }
    const searched = search.buy.trim() !== '' || search.pay.trim() !== '' || isScopeActive(search.scope);
    return searched ? 'No collectables match your search.' : 'No collectables match.';
}

/**
 * Find every collectable again, with all the shops' trades (but the hidden shops')
 * @param app - The app's handlers
 */
function findAll(app: App): void {
    foundIn = app.dataLoader.getAllTrades();
    const trades = foundIn.filter(trade => !isHiddenTrade(trade));
    const known = SERVER_ITEM_RULES.RARE_TYPES;
    all = findCollectables(trades, restoreItem ? { restore: restoreItem, seen: seenItems, known } : { seen: seenItems, known });
}

/**
 * Hide the view: another one shows
 */
export function hideCollectablesPage(): void {
    const page = pageElement();
    if (!page || page.hidden) { return; }
    observer?.disconnect();
    page.hidden = true;
}

/**
 * The search ran again: show what it finds now
 * @param app - The app's handlers
 */
export function followSearch(app: App): void {
    const page = pageElement();
    if (!page || page.hidden || page.dataset['loaded'] !== 'true') { return; }
    // New shop data (also while the view shows), or shown again: a shop hidden since leaves them out
    const again = shownAgain;
    shownAgain = false;
    if (again || app.dataLoader.getAllTrades() !== foundIn) { findAll(app); }
    inShops = findInShops(app);
    void loadIndex().then((index) => {
        if (page.hidden) { return; }
        // The list is left as it is when it would show the same; drawn again, each item shown before stays
        const drawn = draw(page, app, index, true);
        // An item shown from the map stays in front of the player when the list is drawn again
        if (drawn && revealing !== undefined) { reveal(page, revealing); }
        revealing = undefined;
    });
}

/**
 * Show the Collectables view in place of the trades
 * @param app - The app's handlers: the trades and the search
 */
export function showCollectablesPage(app: App): void {
    const page = pageElement();
    if (!page) { return; }
    if (!page.dataset['ready']) {
        page.dataset['ready'] = 'true';
        // Shown first from the Map view, the filter is already the layer's
        state = revealing === undefined ? START_STATE : state;
        replaceContent(page, frameTemplate());
    }
    page.hidden = false;
    if (page.dataset['loaded'] === 'true') {
        // As it was left (Back from an item's trades returns to it): the search's check follows when the page is idle
        shownAgain = true;
        void Promise.all([loadIndex(), loadSeen(configStore.get().historyUrl)]).then(([index, seen]) => {
            const body = page.querySelector<HTMLElement>(PAGE_BODY);
            if (page.hidden || !body) { return; }
            // What the game mods saw, had now after a failure: the list grows by it
            if (seen !== seenItems && seen.length > 0) {
                seenItems = seen;
                findAll(app);
                draw(page, app, index, true);
            }
            drawInView(body, index, `${ICON_SLOT}:not([data-drawn])`);
        });
        return;
    }
    const body = page.querySelector<HTMLElement>(PAGE_BODY);
    if (body) { renderTemplate(loadingTemplate(), body); }
    void Promise.all([loadIndex(), loadRestore(), loadSeen(configStore.get().historyUrl)]).then(([index, restore, seen]) => {
        if (page.hidden) { return; }
        restoreItem = restore;
        seenItems = seen;
        findAll(app);
        inShops = findInShops(app);
        page.dataset['loaded'] = 'true';
        draw(page, app, index);
        // An item pressed on the Map view before the view ever showed
        if (revealing !== undefined) { reveal(page, revealing); }
        revealing = undefined;
    });
}
