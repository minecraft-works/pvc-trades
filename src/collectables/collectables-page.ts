/**
 * The Collectables page (ADR-057): the server's own items found in the shop
 * data and seen by players' game mods (`GET /collectables`), over the trades (which stay as they were, inert, underneath), each
 * card drawn like the game's tooltip with the item as the inventory shows
 * it, its textures fetched from Mojang's jar once its card scrolls into
 * view. Opened at `#collectables` through
 * collectables-page-loader.ts; loaded on demand.
 *
 * @module collectables/collectables-page
 */

import { render } from 'lit-html';

import type { App } from '../app/app.js';
import { isHiddenTrade } from '../app/hidden-shops-setup.js';
import { parseCollectablesIndex, type SeenCollectable } from '../contracts/collectables.js';
import { MappingRuleGuard } from '../data-loader/mapping-rules.js';
import * as g from '../guards.js';
import { withoutFormatCodes } from '../item-facts.js';
import { replaceContent } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { configStore } from '../stores/config-store.js';
import type { Item } from '../types.js';
import { type Collectable, findCollectables, restoreMapped } from './collectable-items.js';
import { countKinds, describeCount, groupCollectables, type KindFilter, type PageState, parseSort, START_STATE } from './collectables-page-state.js';
import { barTemplate, type CardActions, emptyTemplate, frameTemplate, ICON_SLOT, listTemplate, PAGE_BODY } from './collectables-page-view.js';
import { type DrawnIcon, iconTemplate } from './item-icon-view.js';
import { glintTexture, itemIcon, parseTextureIndex, type TextureIndex, type TextureSource } from './texture-index.js';
import { loadTexture } from './texture-loader.js';

/** Where the order is kept; only this lazy page reads it */
const SORT_KEY = 'shop-trades-collectables-sort';

/** The parts of the page the Collectables page covers: inert while it shows */
const COVERED = 'body > header, body > main';

/** The texture index, loaded once; undefined when it couldn't be (the cards then show letters) */
let textureIndex: Promise<TextureIndex | undefined> | undefined;

/** Draws the pictures of the cards in view; disconnected when the page hides */
let observer: IntersectionObserver | undefined;

/** What had the focus before the page showed, to get it back */
let focusBefore: HTMLElement | undefined;

/** Leaves the page (Back, ✕, Esc): set by {@link showCollectablesPage} */
let leave: () => void = () => { /* not shown yet */ };

let state: PageState = START_STATE;

/** Every collectable, found when the page shows */
let all: readonly Collectable[] = [];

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
 * The app's mapping rules, to give mapped items their game type and name back (the file is cached: the data loader read it)
 * @returns The restore function; items stay as they are when the rules can't be had
 */
async function loadRestore(): Promise<(item: Item) => Item> {
    try {
        const response = await fetch(`${import.meta.env.BASE_URL}trade_conversions.json`);
        const rules = g.validate(g.array(MappingRuleGuard), response.ok ? await response.json() : undefined);
        return restoreMapped(rules ?? []);
    } catch {
        return restoreMapped([]);
    }
}

/**
 * The items players' game mods saw, from the history Worker (its answer is cached for ten minutes)
 * @returns Them; none without a history Worker or when it can't be reached
 */
async function loadSeen(): Promise<readonly SeenCollectable[]> {
    const { historyUrl } = configStore.get();
    if (historyUrl === undefined) { return []; }
    try {
        const response = await fetch(new URL('collectables', historyUrl));
        return response.ok ? parseCollectablesIndex(await response.json())?.items ?? [] : [];
    } catch {
        return [];
    }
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
 * The page's element
 * @returns It, or undefined
 */
function pageElement(): HTMLElement | undefined {
    return document.querySelector<HTMLElement>('#collectables-page') ?? undefined;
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
 * @param body - The scrolling body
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
    }, { root: body, rootMargin: '400px 0px' });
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
            leave();
            app.quickSearch.searchItem(side, withoutFormatCodes(collectable.item.name).trim() || collectable.name);
        },
        showPlace: (place, title) => { app.shopMapDialog.openShop(place.x, place.y, place.z, place.world, title); },
    };
}

/**
 * Draw the bar and the cards for the page's state
 * @param page - The page's element
 * @param app - The app's handlers
 * @param index - The texture index
 */
function draw(page: HTMLElement, app: App, index: TextureIndex | undefined): void {
    const groups = groupCollectables(all, state);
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
        kindCounts: countKinds(all),
        leave: () => { leave(); },
        search: (query) => { redraw({ ...state, query }); },
        chooseKind: (kind: KindFilter) => { redraw({ ...state, kind }); },
        chooseSort: (sort) => {
            try { localStorage.setItem(SORT_KEY, sort); } catch { /* Private mode: it lasts this visit */ }
            redraw({ ...state, sort });
        },
    }), bar);
    const empty = all.length === 0 ? 'No collectables in the shops right now.' : 'No collectables match.';
    replaceContent(body, shown === 0 ? emptyTemplate(empty) : listTemplate(groups, cardActions(app)));
    drawInView(body, index);
}

/**
 * Show the trades again, as they were
 */
export function hideCollectablesPage(): void {
    const page = pageElement();
    if (!page || page.hidden) { return; }
    observer?.disconnect();
    page.hidden = true;
    for (const covered of document.querySelectorAll<HTMLElement>(COVERED)) { covered.inert = false; }
    focusBefore?.focus();
    focusBefore = undefined;
}

/**
 * Esc in the page: clears the search first, then leaves
 * @param event - The key
 */
function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape') { return; }
    const search = event.target instanceof HTMLInputElement && event.target.type === 'search' ? event.target : undefined;
    if (search && search.value !== '') { return; }
    leave();
}

/**
 * Show the Collectables page over the trades
 * @param app - The app's handlers: the trades and the search
 * @param onLeave - Leaves the page (its ✕ and Esc): goes back in history
 */
export function showCollectablesPage(app: App, onLeave: () => void): void {
    const page = pageElement();
    if (!page) { return; }
    leave = onLeave;
    if (page.hidden) {
        focusBefore = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
        state = { ...START_STATE, sort: savedSort() };
    }
    if (!page.dataset['ready']) {
        page.dataset['ready'] = 'true';
        page.addEventListener('keydown', onKey);
        replaceContent(page, frameTemplate());
    }
    for (const covered of document.querySelectorAll<HTMLElement>(COVERED)) { covered.inert = true; }
    page.hidden = false;
    const body = page.querySelector<HTMLElement>(PAGE_BODY);
    if (body) { replaceContent(body, emptyTemplate('Loading collectables\u2026')); }
    body?.focus();
    void Promise.all([loadIndex(), loadRestore(), loadSeen()]).then(([index, restore, seen]) => {
        if (page.hidden) { return; }
        const trades = app.dataLoader.getAllTrades().filter(trade => !isHiddenTrade(trade));
        all = findCollectables(trades, { restore, seen });
        draw(page, app, index);
    });
}
