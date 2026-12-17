/**
 * The Collectables view (ADR-057, ADR-058): the server's own items found in
 * the shop data and seen by players' game mods (`GET /collectables`), in place
 * of the trades, each card drawn like the game's tooltip with the item as the
 * inventory shows it, its textures fetched from Mojang's jar once its card
 * scrolls into view. It follows the search: "In shops" shows the collectables
 * the search's trades sell or take, "All seen" also every other one whose
 * name or lore the Buying field names (all of them without a search). Shown
 * by its tab through collectables-page-loader.ts; loaded on demand.
 *
 * @module collectables/collectables-page
 */

import { render } from 'lit-html';

import type { App } from '../app/app.js';
import { readSearchFields } from '../app/dom.js';
import { isHiddenTrade } from '../app/hidden-shops-setup.js';
import { withoutFormatCodes } from '../item-facts.js';
import { replaceContent } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { configStore } from '../stores/config-store.js';
import type { Item } from '../types.js';
import { canShowAllSeen } from '../views/gallery-filter.js';
import { type Collectable, findCollectables } from './collectable-items.js';
import { loadRestore, loadSeen } from './collectable-sources-loader.js';
import { countKinds, describeCount, groupCollectables, type KindFilter, type PageState, parseSort, showCollectables, START_STATE } from './collectables-page-state.js';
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

/** The keys of the collectables the search's trades sell or take */
let inShops: ReadonlySet<string> = new Set();

/** Gives mapped items their game type and name back, once the rules are in */
let restoreItem: ((item: Item) => Item) | undefined;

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
 * Which collectables the search's trades sell or take
 * @param app - The app's handlers
 * @returns Their keys
 */
function findInShops(app: App): ReadonlySet<string> {
    const trades = app.renderer.getResults().map(result => result.trade);
    return new Set(findCollectables(trades, restoreItem ? { restore: restoreItem } : {}).map(collectable => collectable.key));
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
 */
function drawInView(body: HTMLElement, index: TextureIndex | undefined): void {
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) { continue; }
            observer?.unobserve(entry.target);
            drawSlot(entry.target, index);
        }
    }, { rootMargin: '400px 0px' });
    for (const slot of body.querySelectorAll(ICON_SLOT)) { observer.observe(slot); }
}

/**
 * What the cards' buttons do
 * @param app - The app's handlers
 * @returns The actions
 */
function cardActions(app: App): CardActions {
    return {
        showTrades: (collectable) => {
            const side = collectable.sold.length > 0 ? 'buy' : 'pay';
            app.views.show('trades');
            app.quickSearch.searchItem(side, withoutFormatCodes(collectable.item.name).trim() || collectable.name);
        },
        showPlace: (place, title) => { app.shopMapDialog.openShop(place.x, place.y, place.z, place.world, title); },
    };
}

/**
 * Draw the bar and the cards for the view's state and the search
 * @param page - The view's element
 * @param app - The app's handlers
 * @param index - The texture index
 */
function draw(page: HTMLElement, app: App, index: TextureIndex | undefined): void {
    const search = readSearchFields();
    const found = showCollectables(all, inShops, state.show, search);
    const groups = groupCollectables(found, state);
    const shown = groups.flatMap(group => group.items).length;
    const bar = page.querySelector<HTMLElement>('.collectables-page-bar');
    const body = page.querySelector<HTMLElement>(PAGE_BODY);
    if (!bar || !body) { return; }
    const redraw = (next: PageState): void => {
        state = next;
        draw(page, app, index);
    };
    render(barTemplate({
        state,
        count: describeCount(shown, all.length),
        kindCounts: countKinds(found),
        allSeenOff: canShowAllSeen(search.pay) ? undefined : 'With a Paying search, only what the shops take it for shows',
        chooseShow: (show) => { redraw({ ...state, show }); },
        chooseKind: (kind: KindFilter) => { redraw({ ...state, kind }); },
        chooseSort: (sort) => {
            try { localStorage.setItem(SORT_KEY, sort); } catch { /* Private mode: it lasts this visit */ }
            redraw({ ...state, sort });
        },
    }), bar);
    const searched = search.buy.trim() !== '' || search.pay.trim() !== '';
    const noMatch = searched ? 'No collectables match your search.' : 'No collectables match.';
    const empty = all.length === 0 ? 'No collectables in the shops right now.' : noMatch;
    replaceContent(body, shown === 0 ? emptyTemplate(empty) : listTemplate(groups, cardActions(app)));
    drawInView(body, index);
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
    inShops = findInShops(app);
    void loadIndex().then((index) => { if (!page.hidden) { draw(page, app, index); } });
}

/**
 * Show the Collectables view in place of the trades
 * @param app - The app's handlers: the trades and the search
 */
export function showCollectablesPage(app: App): void {
    const page = pageElement();
    if (!page) { return; }
    if (page.hidden) { state = { ...START_STATE, sort: savedSort() }; }
    if (!page.dataset['ready']) {
        page.dataset['ready'] = 'true';
        replaceContent(page, frameTemplate());
    }
    page.hidden = false;
    page.dataset['loaded'] = 'false';
    const body = page.querySelector<HTMLElement>(PAGE_BODY);
    if (body) { replaceContent(body, emptyTemplate('Loading collectables\u2026')); }
    void Promise.all([loadIndex(), loadRestore(), loadSeen(configStore.get().historyUrl)]).then(([index, restore, seen]) => {
        if (page.hidden) { return; }
        restoreItem = restore;
        const trades = app.dataLoader.getAllTrades().filter(trade => !isHiddenTrade(trade));
        all = findCollectables(trades, { restore, seen });
        inShops = findInShops(app);
        page.dataset['loaded'] = 'true';
        draw(page, app, index);
    });
}
