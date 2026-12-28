/**
 * The gallery views' filter (ADR-058): Map Art and Collectables show items
 * that exist whether a shop trades them or not. The search filters them as
 * it filters the trades: "In shops" shows the items of the search's trades,
 * "All" adds every other item players saw that the search's item parts name
 * (the Buying text, its category and biome, the categories left out), and
 * "Placed" shows those of them players saw placed in the world (an item in
 * a frame, a picture on a wall; the Map tab's layers show where). The search's shop
 * parts (Paying, a shop, Nearby, a price change, a filter on the trades)
 * only a shop can answer, so with one of them only the shops' items show.
 * Also the segmented control's options and keys, shared
 * by the views' bars. Pure, and only for lazy code (the initial bundle has
 * views.ts).
 *
 * @module views/gallery-filter
 */

import type { ShopPosition } from '../map/result-shops.js';
import { getWorldId } from '../map/worlds.js';
import { findBiome, receivesFromBiome } from '../search/biomes.js';
import { splitExclusions } from '../search/exclusion.js';
import { findLens, isStackInLens, type Lens } from '../search/lenses.js';
import { findLenses, type SearchScope } from '../search/scope.js';
import type { Item } from '../types.js';
import { isPlainKey, type KeyPress } from './views.js';

/** Which items a gallery view shows: only those the search's shops trade, those placed in the world, or all */
export type ViewShow = 'shops' | 'placed' | 'all';

/** An option of a segmented control in a view's bar */
export interface SegmentOption<T extends string> {
    readonly value: T;
    readonly label: string;
    /** Its name for screen readers and its tooltip, when the label is short */
    readonly name?: string;
    /** How many it shows, after the label */
    readonly count?: number | undefined;
    /** A shorter label for a phone's narrow bar */
    readonly short?: string;
}

/** The gallery views' filter: the same words in each */
export const SHOW_OPTIONS: readonly SegmentOption<ViewShow>[] = [
    { value: 'shops', label: 'In shops', short: 'Shops', name: 'Those the shops of your search trade' },
    { value: 'placed', label: 'Placed', name: 'Those players saw placed in the world, in item frames and on walls' },
    { value: 'all', label: 'All', name: 'Also those no shop sells right now that your search names' },
];

/** The search as the galleries read it */
export interface GallerySearch {
    /** The Buying field, as typed */
    readonly buy: string;
    /** The Paying field, as typed */
    readonly pay: string;
    /** Its pills: categories, biomes, shop, Nearby, price change and filters */
    readonly scope: SearchScope;
}

/** An item of a gallery, as the filter sees it */
export interface GalleryEntry {
    /** What it is called and says (name, lore, type), any case */
    readonly text: string;
    /** The stacks it is: as the game has it, and as the shops list it */
    readonly stacks: readonly Item[];
    /** A trade of the search sells it */
    readonly sold: boolean;
    /** A trade of the search takes it as payment */
    readonly wanted: boolean;
    /** Players saw it placed in the world: in an item frame or a display, or on a wall */
    readonly placed: boolean;
    /** This entry is a collectable (even if its reason, e.g. custom potion effects, is not on Item) */
    readonly collectable?: boolean;
}

/** How far the arrow keys move along a segmented control */
const OPTION_STEPS: Readonly<Record<string, number | undefined>> = { ArrowLeft: -1, ArrowRight: 1 };

/**
 * The option an arrow key moves to in a segmented control, round from the
 * ends; a key with a modifier is left to the browser (Alt+← is Back)
 * @param options - The options
 * @param chosen - The index of the chosen one (-1 for none)
 * @param press - The key pressed
 * @returns The option, or undefined for another key
 */
export function stepOption<T extends string>(options: readonly SegmentOption<T>[], chosen: number, press: KeyPress): SegmentOption<T> | undefined {
    const step = OPTION_STEPS[press.key];
    if (step === undefined || options.length === 0 || !isPlainKey(press)) { return undefined; }
    return options[(chosen + step + options.length) % options.length];
}

/**
 * Whether a text has every word the Buying field asks for and none of the
 * terms it leaves out (`-word`, `-"two words"`); quotes, which mark an exact
 * name in the trades, only group words here
 * @param text - What an item is called and says (name, lore), any case
 * @param query - The Buying field, as typed
 * @returns True for a field without words
 */
export function matchesBuyingText(text: string, query: string): boolean {
    const { include, exclude } = splitExclusions(query.toLowerCase());
    const haystack = text.toLowerCase();
    const words = include.replaceAll('"', ' ').split(/\s+/u).filter(Boolean);
    const leftOut = exclude.map(term => term.replaceAll('"', '').trim()).filter(Boolean);
    return words.every(word => haystack.includes(word)) && !leftOut.some(term => haystack.includes(term));
}

/**
 * What a gallery is asked: its filter and the search. Drawn again for the
 * same question (new shop data, the view shown again) it keeps the player's
 * place; a new question shows its answer from the start (ADR-064)
 * @param show - The filter
 * @param search - The search
 * @returns The question, comparable with `===`
 */
export function galleryQuestion(show: ViewShow, search: GallerySearch): string {
    return JSON.stringify([show, search.buy.trim().toLowerCase(), search.pay.trim().toLowerCase(), search.scope]);
}
/**
 * Why items no shop sells can't show: the search has a part only a shop can answer
 * @param search - The search
 * @returns What says so, or undefined when they can show
 *
 * @example
 * unsoldBlocker({ buy: '', pay: 'diamond', scope: EMPTY_SCOPE }) // 'Only shops can answer a Paying search'
 */
export function unsoldBlocker(search: GallerySearch): string | undefined {
    const { scope } = search;
    const part = [
        [search.pay.trim() !== '' || scope.payLens !== undefined || scope.payBiome !== undefined, 'a Paying search'],
        [scope.shop !== undefined, 'a shop or owner'],
        [scope.picture !== undefined, 'one picture\u2019s trades'],
        [scope.nearby !== undefined, 'Nearby'],
        [scope.priceChange !== undefined, 'a price change'],
        [Object.values(scope.filters).some(Boolean), 'a filter on the trades'],
    ].find(([set]) => set === true)?.[1];
    return typeof part === 'string' ? `Only shops can answer ${part}` : undefined;
}

/**
 * Whether the Buying side asks for something: text, a category or biome, or categories left out
 * @param search - The search
 * @returns True when it does
 */
function asksBuying(search: GallerySearch): boolean {
    const { scope } = search;
    return search.buy.trim() !== '' || scope.buyLens !== undefined || scope.buyBiome !== undefined || scope.excludedLenses.length > 0;
}

/**
 * Whether a gallery entry is in a lens: a known collectable is always in
 * Collectables and never in Rarities (even for custom potion effects, which
 * Item does not carry)
 * @param entry - The gallery entry
 * @param lens - The lens to check
 * @returns True when it matches
 */
function matchesLens(entry: GalleryEntry, lens: Lens): boolean {
    if (entry.collectable === true) {
        if (lens.id === 'collectables') { return true; }
        if (lens.id === 'rarities') { return false; }
    }
    return entry.stacks.some(stack => isStackInLens(stack, lens));
}

/**
 * A check whether an item is what the search's Buying side names: its text,
 * category and biome, and none of the categories left out
 * @param search - The search
 * @returns For an item: whether it matches
 */
function createItemMatcher(search: GallerySearch): (entry: GalleryEntry) => boolean {
    const { scope } = search;
    const lens = findLens(scope.buyLens);
    const biome = findBiome(scope.buyBiome);
    const leftOut = findLenses(scope.excludedLenses);
    return entry => matchesBuyingText(entry.text, search.buy)
        && (!lens || matchesLens(entry, lens))
        && (!biome || entry.stacks.some(stack => receivesFromBiome({ resultItem: stack, shulkerItems: undefined }, biome)))
        && !leftOut.some(out => matchesLens(entry, out));
}

/**
 * Which items a gallery view shows of the search: those its trades sell (or,
 * when it names nothing to buy or names this, take), and with "All" every
 * other one the search's Buying side names, unless a part of the search only
 * a shop can answer is on ({@link unsoldBlocker}); "Placed" shows those of
 * "All" that players saw placed
 * @param show - The view's choice
 * @param search - The search
 * @returns For an item: whether it shows
 *
 * @example
 * createShownCheck('all', { buy: 'signpost', pay: '', scope: EMPTY_SCOPE })(unsoldSignpost) // true
 * createShownCheck('all', { buy: '', pay: '', scope: { ...EMPTY_SCOPE, buyLens: 'claims' } })(unsoldCoin) // false
 * createShownCheck('placed', { buy: '', pay: '', scope: EMPTY_SCOPE })(soldNotPlacedHelmet) // false
 */
export function createShownCheck(show: ViewShow, search: GallerySearch): (entry: GalleryEntry) => boolean {
    const unsold = show !== 'shops' && unsoldBlocker(search) === undefined;
    const buying = asksBuying(search);
    const matches = createItemMatcher(search);
    const found = (entry: GalleryEntry): boolean => entry.sold
        || (entry.wanted && (!buying || matches(entry)))
        || (unsold && matches(entry));
    return show === 'placed' ? entry => entry.placed && found(entry) : found;
}

/** An item of a gallery as its layer on the Map view sees it (ADR-058 §2a) */
export interface LayerItem {
    /** The item's key in its gallery */
    readonly key: string;
    /** The search's trades of it: where it is in the shops */
    readonly trades: readonly ShopPosition[];
    /** Where players saw it placed: item frames, displays, walls */
    readonly places: readonly ShopPosition[];
}

/** A place on the map where a layer draws an item */
export interface LayerSpot extends ShopPosition {
    /** The same while it shows the same item at the same place */
    readonly key: string;
}

/**
 * Where a layer draws an item: at each shop of the search that trades it
 * (once a shop), where players placed it, or both
 * @param item - The item, of those its gallery shows with this choice
 * @param show - The layer's choice
 * @returns The places, shops first
 *
 * @example
 * layerSpots({ key: 'egg', trades: [shop, shop], places: [frame] }, 'all').length // 2
 */
export function layerSpots(item: LayerItem, show: ViewShow): readonly LayerSpot[] {
    const spotOf = (where: string) => (position: ShopPosition): LayerSpot => {
        const { x, y, z, world } = position;
        return { x, y, z, world, key: `${item.key}@${where}:${String(x)},${String(y)},${String(z)},${getWorldId(world)}` };
    };
    const shops = show === 'placed' ? [] : item.trades.map(spotOf('shop'));
    const placed = show === 'shops' ? [] : item.places.map(spotOf('placed'));
    return [...new Map([...shops, ...placed].map(spot => [spot.key, spot])).values()];
}
