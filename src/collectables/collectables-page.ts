/**
 * The Collectables view (ADR-057, ADR-058): the server's own items found in
 * the shop data and seen by players' game mods (`GET /collectables`), in place
 * of the trades, each card drawn like the game's tooltip with the item as the
 * inventory shows it, its textures fetched from Mojang's jar once its card
 * scrolls into view. It follows the search, pills and all: "In shops" shows
 * the collectables the search's trades sell (or take), "Also unsold" also
 * every other one its Buying side names (all of them without a search). Shown
 * by its tab through collectables-page-loader.ts; loaded on demand.
 *
 * @module collectables/collectables-page
 */

import { render } from 'lit-html';

import type { App } from '../app/app.js';
import { readGallerySearch } from '../app/gallery-search.js';
import { isHiddenTrade } from '../app/hidden-shops-setup.js';
import { followBarOnScroll } from '../rendering/gallery-bar-view.js';
import { replaceContent } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { isScopeActive } from '../search/scope.js';
import { configStore } from '../stores/config-store.js';
import type { Item } from '../types.js';
import { unsoldBlocker } from '../views/gallery-filter.js';
import { type Collectable, findCollectables } from './collectable-items.js';
import { loadRestore, loadSeen } from './collectable-sources-loader.js';
import { groupCollectables, type InShops, inShopsOf, type PageState, parseSort, showCollectables, START_STATE } from './collectables-page-state.js';
import { barTemplate, type CardActions, emptyTemplate, frameTemplate, ICON_SLOT, listTemplate, PAGE_BODY } from './collectables-page-view.js';
import { type DrawnIcon, iconTemplate } from './item-icon-view.js';
import { glintTexture, itemIcon, parseTextureIndex, type TextureIndex, type TextureSource } from './texture-index.js';
import { loadTexture } from './texture-loader.js';

/** Where the order is kept; only this lazy page reads it */
const SORT_KEY = 'shop-trades-collectables-sort';

/** The texture index, loaded once; undefined when it couldn't be (the cards then show letters) */
let textureIndex: Promise<TextureIndex | undefined> | undefined;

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

/** The view showed again as it was left: the next search's check scrolls to its top if the list changed */
let shownAgain = false;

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
 * The texture index, fetched once next to the config
 * @returns It, or undefined (told once)
 */
async function loadIndex(): Promise<TextureIndex | undefined> {
    textureIndex ??= fetchIndex().then((index) => {
        if (!index) { showToast({ message: 'Couldn\u2019t load the item pictures. The collectables show without them.', tone: 'alert' }); }
        return index;
    });
    return textureIndex;
}

/**
 * The order the player chose last time
 * @returns It, the most traded at first
 */
function savedSort(): PageState['sort'] {
    try {
        return parseSort(localStorage.getItem(SORT_KEY));
    } catch {
        return 'traded';
    }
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
 * @param item - The stack
 * @returns Its icon, loaded, or undefined when the index can't draw it or a texture can't be had
 */
async function drawnIcon(index: TextureIndex, item: Item): Promise<DrawnIcon | undefined> {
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
    return loaded.length === layers.length ? { kind: 'flat', layers: loaded, glint } : undefined;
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
    render(iconTemplate(undefined, collectable.name), slot);
    if (!index) { return; }
    void drawnIcon(index, collectable.item).then((icon) => {
        // The card may show another item by now
        if (icon && slot.dataset['key'] === key) {
            render(iconTemplate(icon, collectable.name), slot);
            slot.dataset['drawn'] = 'true';
        }
    });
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
        showPlaces: (places, title) => { app.shopMapDialog.openPlaces(places.map(({ x, y, z, world }) => ({ x, y, z, world, title }))); },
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
    const groups = groupCollectables(found, state.sort);
    const bar = page.querySelector<HTMLElement>('.collectables-page-bar');
    const body = page.querySelector<HTMLElement>(PAGE_BODY);
    if (!bar || !body) { return false; }
    const counts = {
        shops: showCollectables(all, inShops, 'shops', search).length,
        all: showCollectables(all, inShops, 'all', search).length,
    };
    const key = JSON.stringify([state, unsoldOff ?? '', counts, all.length, groups.map(group => [group.label, group.items.map(item => [item.key, item.tradeSearch?.count])])]);
    if (onlyIfChanged && key === drawnKey) { return false; }
    drawnKey = key;
    const redraw = (next: PageState): void => {
        state = next;
        draw(page, app, index);
    };
    render(barTemplate({
        chooseShow: (show) => { redraw({ ...state, show }); },
        chooseSort: (sort) => {
            try { localStorage.setItem(SORT_KEY, sort); } catch { /* Private mode: it lasts this visit */ }
            redraw({ ...state, sort });
        },
        counts,
        state,
        unsoldOff,
    }), bar);
    const searched = search.buy.trim() !== '' || search.pay.trim() !== '' || isScopeActive(search.scope);
    const noMatch = searched ? 'No collectables match your search.' : 'No collectables match.';
    const empty = all.length === 0 ? 'No collectables in the shops right now.' : noMatch;
    replaceContent(body, found.length === 0 ? emptyTemplate(empty) : listTemplate(groups, cardActions(app)));
    drawInView(body, index);
    return true;
}

/**
 * Find every collectable again, with all the shops' trades (but the hidden shops')
 * @param app - The app's handlers
 */
function findAll(app: App): void {
    const trades = app.dataLoader.getAllTrades().filter(trade => !isHiddenTrade(trade));
    all = findCollectables(trades, restoreItem ? { restore: restoreItem, seen: seenItems } : { seen: seenItems });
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
    // Showing again, the shops' trades may have changed since
    const again = shownAgain;
    shownAgain = false;
    if (again) { findAll(app); }
    inShops = findInShops(app);
    void loadIndex().then((index) => {
        if (page.hidden) { return; }
        // The list is left as it is when it would show the same: no flash, the scroll stays
        if (draw(page, app, index, true) && again) { globalThis.scrollTo(0, 0); }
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
        state = { ...START_STATE, sort: savedSort() };
        replaceContent(page, frameTemplate());
    }
    page.hidden = false;
    followBarOnScroll(page, '.gallery-bar');
    if (page.dataset['loaded'] === 'true') {
        // As it was left (Back from an item's trades returns to it): the search's check follows when the page is idle
        shownAgain = true;
        void loadIndex().then((index) => {
            const body = page.querySelector<HTMLElement>(PAGE_BODY);
            if (!page.hidden && body) { drawInView(body, index, `${ICON_SLOT}:not([data-drawn])`); }
        });
        return;
    }
    const body = page.querySelector<HTMLElement>(PAGE_BODY);
    if (body) { replaceContent(body, emptyTemplate('Loading collectables\u2026')); }
    void Promise.all([loadIndex(), loadRestore(), loadSeen(configStore.get().historyUrl)]).then(([index, restore, seen]) => {
        if (page.hidden) { return; }
        restoreItem = restore;
        seenItems = seen;
        findAll(app);
        inShops = findInShops(app);
        page.dataset['loaded'] = 'true';
        draw(page, app, index);
    });
}
