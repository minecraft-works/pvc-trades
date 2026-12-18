/**
 * What the Collectables view shows (ADR-057, ADR-058): the collectables the
 * search finds (those its trades sell, or take, and with "Also unsold" every
 * other one its Buying side names), grouped by the Buying menu's categories
 * (the words the search filters by), each
 * group in the chosen order. Pure; the view (collectables-page.ts) keeps the
 * state and draws it.
 *
 * @module collectables/collectables-page-state
 */

import { LENSES } from '../search/lenses.js';
import { createShownCheck, type GalleryEntry, type GallerySearch, type ViewShow } from '../views/gallery-filter.js';
import type { Collectable, CollectablePlace } from './collectable-items.js';

/** The orders the page offers */
export type CollectableSort = 'traded' | 'name';

/** What the page shows */
export interface PageState {
    readonly show: ViewShow;
    readonly sort: CollectableSort;
}

/** The collectables of one category of the Buying menu, or of none ("Other"), as the page lists them */
export interface CollectableGroup {
    readonly label: string;
    readonly items: readonly Collectable[];
}

/** The collectables the search's trades have: the keys of those they sell, and of those they take */
export interface InShops {
    readonly sold: ReadonlySet<string>;
    readonly wanted: ReadonlySet<string>;
}

/** The group of the collectables in no category, last */
const OTHER = 'Other';

/** The orders, in the menu's order */
export const SORTS: readonly { readonly value: CollectableSort; readonly label: string }[] = [
    { value: 'traded', label: 'Most traded' },
    { value: 'name', label: 'Name' },
];

/** What the page shows at first */
export const START_STATE: PageState = { show: 'all', sort: 'traded' };

/**
 * An order from a stored or chosen value
 * @param value - Anything
 * @returns It when it is one, else the first
 */
export function parseSort(value: unknown): CollectableSort {
    return SORTS.find(sort => sort.value === value)?.value ?? 'traded';
}

/**
 * What the search's trades have, from the collectables found in them
 * @param found - The collectables of the search's trades
 * @returns The keys of those they sell, and of those they take
 */
export function inShopsOf(found: readonly Collectable[]): InShops {
    return {
        sold: new Set(found.filter(collectable => collectable.sold.length > 0).map(collectable => collectable.key)),
        wanted: new Set(found.filter(collectable => collectable.wanted.length > 0).map(collectable => collectable.key)),
    };
}

/**
 * A collectable as the galleries' filter sees it
 * @param collectable - The collectable
 * @param inShops - What the search's trades sell and take
 * @returns Its text, its stacks (as the game has it, and as the shops sell it), and whether the search's trades have it
 */
function toEntry(collectable: Collectable, inShops: InShops): GalleryEntry {
    return {
        text: collectable.searchText,
        stacks: [collectable.item, ...collectable.sold.map(trade => trade.resultItem)],
        sold: inShops.sold.has(collectable.key),
        wanted: inShops.wanted.has(collectable.key),
    };
}

/**
 * The collectables the search finds: those its trades sell (or take), and
 * with "Also unsold" every other one its Buying side names
 * @param all - Every collectable, from all the shops and what the game mods saw
 * @param inShops - What the search's trades sell and take
 * @param show - Also unsold, or In shops
 * @param search - The search
 * @returns Them, in their order
 */
export function showCollectables(all: readonly Collectable[], inShops: InShops, show: ViewShow, search: GallerySearch): readonly Collectable[] {
    const isShown = createShownCheck(show, search);
    return all.filter(collectable => isShown(toEntry(collectable, inShops)));
}

/**
 * The shops that trade it, sold or taken
 * @param collectable - The collectable
 * @returns How many trades
 */
function tradeCount(collectable: Collectable): number {
    return collectable.sold.length + collectable.wanted.length;
}

/**
 * The collectables to show, by the Buying menu's categories: the page groups
 * by the words the search filters by
 * @param shown - The collectables the search finds
 * @param sort - The order
 * @returns The categories that have one, in the menu's order, then those in none ("Other"), each sorted
 *
 * @example
 * groupCollectables(found, 'name') // [{ label: 'Gear', items: [Berserk, …] }, …, { label: 'Other', items: [Nerchius Poop] }]
 */
export function groupCollectables(shown: readonly Collectable[], sort: CollectableSort): readonly CollectableGroup[] {
    const sorted = sort === 'name'
        ? shown.toSorted((a, b) => a.name.localeCompare(b.name))
        : shown.toSorted((a, b) => tradeCount(b) - tradeCount(a) || a.name.localeCompare(b.name));
    return [
        ...LENSES.map(lens => ({ label: lens.label, items: sorted.filter(collectable => collectable.category === lens.id) })),
        { label: OTHER, items: sorted.filter(collectable => collectable.category === undefined) },
    ].filter(group => group.items.length > 0);
}

/** How a place's world is told after its coordinates; the overworld goes without */
const WORLD_SUFFIXES: Readonly<Record<CollectablePlace['world'], string>> = { overworld: '', the_nether: ' in the Nether', the_end: ' in the End' };

/**
 * Where an item frame or display is, in words
 * @param place - The place
 * @returns e.g. "812, 70, −1204 in the Nether"
 */
export function describePlace(place: Readonly<CollectablePlace>): string {
    const coordinates = [place.x, place.y, place.z].map(value => String(value).replace('-', '\u2212')).join(', ');
    return `${coordinates}${WORLD_SUFFIXES[place.world]}`;
}