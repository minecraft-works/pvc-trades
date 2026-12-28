/**
 * The Map Art view's state (ADR-049 section 10, ADR-058), pure: the filter,
 * photo size the player chose, the colours and groups the photos are ordered
 * by, and what the view shows from them and the search (the
 * photos in their groups, the count and the empty text). The view
 * (map-art-page.ts) keeps one and draws it with map-art-page-view.ts.
 *
 * @module map-art/map-art-page-state
 */

import { isScopeActive } from '../search/scope.js';
import { createShownCheck, type GallerySearch, type SegmentOption, type ViewShow } from '../views/gallery-filter.js';
import type { PhotoGroup } from './map-art-grouping.js';
import { type GalleryPicture, pictureEntry } from './map-art-index.js';
import type { MapSignature } from './map-art-signature.js';
import { type ArtSort, groupPictures, type HandGroups } from './map-art-sort.js';
import { type HandStacks, stackPhotos } from './map-art-stacks.js';
import type { Twins } from './map-art-twins.js';

/** How large the photos are: the height of their rows */
export type CardSize = 'small' | 'medium' | 'large';

/** The photo size's options */
export const SIZES: readonly SegmentOption<CardSize>[] = [
    { value: 'small', label: 'S', name: 'Small photos' },
    { value: 'medium', label: 'M', name: 'Medium photos' },
    { value: 'large', label: 'L', name: 'Large photos' },
];

/** The sort order's options */
export const SORTS: readonly SegmentOption<ArtSort>[] = [
    { value: 'color', label: 'Colour', name: 'Group similar colours together' },
    { value: 'newest', label: 'Last added', short: 'Added', name: 'Most recently added first' },
    { value: 'size', label: 'Size', name: 'Largest pictures first (in maps)' },
];

/** What the page shows and how; the page replaces it as it changes */
export interface PageState {
    /** The photo size: the player's last choice */
    readonly cardSize: CardSize;
    /** The sort order: the player's last choice */
    readonly sort: ArtSort;

    /** The filter shown, kept when the photos are drawn again after an arrangement */
    readonly filter: ViewShow;
    /** The maps' colour signatures the photos are ordered by, loaded with the index the first time the view shows */
    readonly signatures: ReadonlyMap<string, MapSignature> | undefined;
    /** The groups trusted players made by hand, loaded with the signatures and again after each change */
    readonly handGroups: HandGroups | undefined;
    /** The near copies among the maps, loaded with the signatures: the photos stack once they are in */
    readonly twins: Twins | undefined;
    /** The stacks trusted players made by hand, loaded with the groups */
    readonly handStacks: HandStacks | undefined;
}

/** The photos to draw: in their groups, and in one list for the viewer's ‹ › */
export interface ShownPhotos {
    readonly groups: readonly PhotoGroup<GalleryPicture>[];
    readonly listed: readonly GalleryPicture[];
    /** How many each choice of the filter shows */
    readonly counts: Readonly<Record<ViewShow, number>>;
    /** Sorted by colour with the colours in: groups a trusted player can change */
    readonly grouped: boolean;
    /** What the page says when there are none */
    readonly empty: string;
}

/**
 * Read a stored photo size
 * @param stored - What was kept, if anything
 * @returns The size, large when unknown
 */
export function parseCardSize(stored: string | null | undefined): CardSize {
    return SIZES.find(({ value }) => value === stored)?.value ?? 'large';
}

/**
 * Read a stored sort order
 * @param stored - What was kept, if anything
 * @returns The sort order, colour when unknown
 */
export function parseSort(stored: string | null | undefined): ArtSort {
    return SORTS.find(({ value }) => value === stored)?.value ?? 'color';
}

/**
 * The state the page starts with each time it shows
 * @param saved - The photo size and sort order the player chose last time
 * @param saved.cardSize - The photo size
 * @param saved.sort - The sort order (colour by default)
 * @param loaded - The colours and groups already loaded on an earlier visit
 * @returns The state: every picture, the filter at All
 */
export function startPageState(
    saved: { readonly cardSize: CardSize; readonly sort?: ArtSort },
    loaded?: Pick<PageState, 'signatures' | 'handGroups' | 'twins' | 'handStacks'>,
): PageState {
    return { filter: 'all', sort: 'color', ...saved, signatures: loaded?.signatures, handGroups: loaded?.handGroups, twins: loaded?.twins, handStacks: loaded?.handStacks };
}

/**
 * The photos the page shows: those the search and the filter let through,
 * near copies stacked, ordered by colour (in groups once the colours are in),
 * last added, or size
 * @param pictures - Every picture, with the sales the search's trades make
 * @param state - The page's state
 * @param search - The search: with "All", a picture no shop sells shows when its Buying side names it
 * @returns The photos, how many each filter shows, and what to say without any
 */
export function showPhotos(pictures: readonly GalleryPicture[], state: Readonly<PageState>, search: GallerySearch): ShownPhotos {
    const show = state.filter;
    const entries = pictures.map(picture => ({ picture, entry: pictureEntry(picture) }));
    const count = (filter: ViewShow): number => entries.filter(({ entry }) => createShownCheck(filter, search)(entry)).length;
    const isShown = createShownCheck(show, search);
    const shown = entries.filter(({ entry }) => isShown(entry)).map(({ picture }) => picture);
    // Near copies stack first: a stack is sorted and grouped as its front photo
    const stacked = state.twins ? stackPhotos(shown, state.twins, state.handStacks) : shown;
    const groups = groupPictures(stacked, { sort: state.sort, signatures: state.signatures, handGroups: state.handGroups });
    const searched = search.buy.trim() !== '' || search.pay.trim() !== '' || isScopeActive(search.scope);
    return {
        groups,
        listed: groups.flatMap(group => group.photos),
        counts: { shops: count('shops'), placed: count('placed'), all: count('all') },
        grouped: state.sort === 'color' && state.signatures !== undefined,
        empty: describeEmpty(pictures.length, show, searched),
    };
}

/**
 * What the page says when it shows no photo
 * @param total - How many pictures players saw
 * @param show - The filter
 * @param searched - Whether a search field has text
 * @returns The text
 */
function describeEmpty(total: number, show: ViewShow, searched: boolean): string {
    if (total === 0) { return 'No map art yet.'; }
    if (searched) { return 'No map art matches your search.'; }
    if (show === 'placed') { return 'Nobody saw these pictures hanging yet.'; }
    return show === 'shops' ? 'None of these pictures is for sale in a shop right now.' : 'No map art yet.';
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
 * The photos of an item's pictures, for the viewer: each the larger picture it
 * is part of, once; a picture the gallery doesn't list (an older index) on its own
 * @param gallery - Every picture
 * @param item - The pictures' hashes, and the item's name for one without its own
 * @param item.hashes - The pictures' hashes, in the item's order
 * @param item.name - The item's name
 * @returns The photos, in the item's order
 */
export function photosOf(gallery: readonly GalleryPicture[], item: { readonly hashes: readonly string[]; readonly name: string }): readonly GalleryPicture[] {
    return [...new Set(item.hashes.map(hash => gallery.find(picture => holds(picture, hash))
        ?? { hash, name: item.name, places: [], at: 0, first: 0, sales: [] }))];
}
