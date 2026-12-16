/**
 * What the Collectables page shows (ADR-057): the collectables of one kind
 * (or all) that match the page's search, grouped by kind in a fixed order,
 * each group in the chosen order. Pure; the page (collectables-page.ts)
 * keeps the state and draws it.
 *
 * @module collectables/collectables-page-state
 */

import type { Collectable, CollectableKind, CollectablePlace } from './collectable-items.js';

/** The kind filter: one kind, or all */
export type KindFilter = CollectableKind | 'all';

/** The orders the page offers */
export type CollectableSort = 'traded' | 'name';

/** What the page shows */
export interface PageState {
    readonly kind: KindFilter;
    readonly query: string;
    readonly sort: CollectableSort;
}

/** The collectables of one kind, as the page lists them */
export interface CollectableGroup {
    readonly kind: CollectableKind;
    readonly label: string;
    readonly items: readonly Collectable[];
}

/** The kinds, in the page's order, with their names */
export const KINDS: readonly { readonly value: CollectableKind; readonly label: string }[] = [
    { value: 'gear', label: 'Armour & tools' },
    { value: 'papers', label: 'Tickets & certificates' },
    { value: 'coins', label: 'Coins & tokens' },
    { value: 'claims', label: 'Claim blocks' },
    { value: 'eggs', label: 'Mob eggs' },
    { value: 'other', label: 'Other' },
];

/** The orders, in the menu's order */
export const SORTS: readonly { readonly value: CollectableSort; readonly label: string }[] = [
    { value: 'traded', label: 'Most traded' },
    { value: 'name', label: 'Name' },
];

/** What the page shows at first */
export const START_STATE: PageState = { kind: 'all', query: '', sort: 'traded' };

/**
 * An order from a stored or chosen value
 * @param value - Anything
 * @returns It when it is one, else the first
 */
export function parseSort(value: unknown): CollectableSort {
    return SORTS.find(sort => sort.value === value)?.value ?? 'traded';
}

/**
 * How many collectables each kind has, for the filter's labels
 * @param all - Every collectable
 * @returns Per kind (and `all`)
 */
export function countKinds(all: readonly Collectable[]): Readonly<Record<KindFilter, number>> {
    const counts: Record<KindFilter, number> = { all: all.length, gear: 0, papers: 0, coins: 0, claims: 0, eggs: 0, other: 0 };
    for (const collectable of all) { counts[collectable.kind]++; }
    return counts;
}

/**
 * Whether a collectable matches the search: every word somewhere in its name, lore or type
 * @param collectable - The collectable
 * @param query - The search, as typed
 * @returns True for an empty search
 */
function matches(collectable: Collectable, query: string): boolean {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return words.every(word => collectable.searchText.includes(word));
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
 * The collectables to show, by kind
 * @param all - Every collectable
 * @param state - The kind, the search and the order
 * @returns The kinds that have one, in the page's order, each sorted
 *
 * @example
 * groupCollectables(all, { kind: 'all', query: 'coin', sort: 'name' }) // [{ label: 'Coins & tokens', items: [BB Coin, Event Coin, …] }]
 */
export function groupCollectables(all: readonly Collectable[], state: PageState): readonly CollectableGroup[] {
    const shown = all.filter(collectable => (state.kind === 'all' || collectable.kind === state.kind) && matches(collectable, state.query));
    const sorted = state.sort === 'name'
        ? shown.toSorted((a, b) => a.name.localeCompare(b.name))
        : shown.toSorted((a, b) => tradeCount(b) - tradeCount(a) || a.name.localeCompare(b.name));
    return KINDS
        .map(({ value, label }) => ({ label, kind: value, items: sorted.filter(collectable => collectable.kind === value) }))
        .filter(group => group.items.length > 0);
}

/**
 * The page's count, after its title
 * @param shown - How many it shows
 * @param total - How many there are
 * @returns e.g. "178", or "12 of 178" while filtered
 */
export function describeCount(shown: number, total: number): string {
    return shown === total ? String(total) : `${String(shown)} of ${String(total)}`;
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