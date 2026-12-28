/**
 * What the Collectables view shows (ADR-057, ADR-058): the collectables the
 * search finds (those its trades sell, or take, with "All" every other one
 * its Buying side names, and with "Placed" those of them players saw in an
 * item frame or display), grouped by what they are for (the GCU Union's
 * event collectibles, vouchers, currency, gear …), each
 * group in the chosen order. Pure; the view (collectables-page.ts) keeps the
 * state and draws it.
 *
 * @module collectables/collectables-page-state
 */

import { createShownCheck, type GalleryEntry, type GallerySearch, type LayerItem, type SegmentOption, type ViewShow } from '../views/gallery-filter.js';
import { COLLECTABLE_GROUPS, OTHER_GROUP } from './collectable-groups.js';
import type { Collectable, CollectablePlace } from './collectable-items.js';

/** How the Collectables view orders its items */
export type CollectableSort = 'type' | 'newest';

/** The sort order's options */
export const SORTS: readonly SegmentOption<CollectableSort>[] = [
    { value: 'type', label: 'Type', name: 'Group by type' },
    { value: 'newest', label: 'Last added', short: 'Added', name: 'Most recently added first' },
];

/** What the page shows */
export interface PageState {
    readonly show: ViewShow;
    readonly sort: CollectableSort;
}

/** The collectables of one group, as the page lists them (label is undefined for a flat list) */
export interface CollectableGroup {
    readonly label: string | undefined;
    readonly items: readonly Collectable[];
}

/** The collectables the search's trades have: the keys of those they sell, and of those they take */
export interface InShops {
    readonly sold: ReadonlySet<string>;
    readonly wanted: ReadonlySet<string>;
}

/** What the page shows at first */
export const START_STATE: PageState = { show: 'all', sort: 'type' };

/**
 * Read a stored sort order
 * @param stored - What was kept, if anything
 * @returns The sort order, type when unknown
 */
export function parseSort(stored: string | null | undefined): CollectableSort {
    return SORTS.find(({ value }) => value === stored)?.value ?? 'type';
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
 * @returns Its text, its stacks (as the game has it, and as the shops sell it), whether the search's trades have it, and whether players saw it placed
 */
function toEntry(collectable: Collectable, inShops: InShops): GalleryEntry {
    return {
        text: collectable.searchText,
        stacks: [collectable.item, ...collectable.sold.map(trade => trade.resultItem)],
        sold: inShops.sold.has(collectable.key),
        wanted: inShops.wanted.has(collectable.key),
        placed: collectable.places.length > 0,
        collectable: true,
    };
}

/**
 * The collectables the search finds: those its trades sell (or take), with
 * "All" every other one its Buying side names, and with "Placed" those of
 * them players saw placed
 * @param all - Every collectable, from all the shops and what the game mods saw
 * @param inShops - What the search's trades sell and take
 * @param show - In shops, Placed or All
 * @param search - The search
 * @returns Them, in their order
 */
export function showCollectables(all: readonly Collectable[], inShops: InShops, show: ViewShow, search: GallerySearch): readonly Collectable[] {
    const isShown = createShownCheck(show, search);
    return all.filter(collectable => isShown(toEntry(collectable, inShops)));
}

/** A collectable as the Map view's Collectables layer draws it: where it is in the search's shops and where it was placed */
export interface LayerCollectable {
    readonly collectable: Collectable;
    readonly item: LayerItem;
}

/**
 * The collectables the Map view's layer draws for the search, as the view
 * shows them with the same choice, with the shops of the search that sell
 * or take each one
 * @param all - Every collectable, from all the shops and what the game mods saw
 * @param inSearch - The collectables of the search's trades
 * @param show - In shops, Placed or All
 * @param search - The search
 * @returns Them, with their shops and places
 */
export function layerCollectables(all: readonly Collectable[], inSearch: readonly Collectable[], show: ViewShow, search: GallerySearch): readonly LayerCollectable[] {
    const traded = new Map(inSearch.map(found => [found.key, [...found.sold, ...found.wanted]]));
    return showCollectables(all, inShopsOf(inSearch), show, search).map(collectable => ({
        collectable,
        item: { key: collectable.key, trades: traded.get(collectable.key) ?? [], places: collectable.places },
    }));
}

/**
 * The collectables to show: grouped by what they are for (collectable-groups.ts)
 * when sorted by type, or one flat list newest added first
 * @param shown - The collectables the search finds
 * @param sort - How to order them (default `'type'`)
 * @returns The groups that have one by name with "Other" last, or a single flat group
 *
 * @example
 * groupCollectables(found) // [{ label: 'GCU Union', items: [GCU Events Collectible: 9, …] }, …, { label: 'Other', items: [Nerchius Poop] }]
 */
export function groupCollectables(shown: readonly Collectable[], sort: CollectableSort = 'type'): readonly CollectableGroup[] {
    if (sort === 'newest') {
        const newest = shown.toSorted((a, b) => b.first - a.first
            || a.name.localeCompare(b.name, undefined, { numeric: true })
            || a.key.localeCompare(b.key));
        return newest.length > 0 ? [{ label: undefined, items: newest }] : [];
    }
    const sorted = shown.toSorted((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const byName = COLLECTABLE_GROUPS.toSorted((a, b) => a.label.localeCompare(b.label));
    return [...byName, OTHER_GROUP]
        .map(group => ({ label: group.label, items: sorted.filter(collectable => collectable.group === group.id) }))
        .filter(group => group.items.length > 0);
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