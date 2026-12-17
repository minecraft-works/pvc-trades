/**
 * The Map Art view's state (ADR-049 section 10, ADR-058), pure: the filter,
 * photo size and order the player chose, the colours and groups for the
 * Similar order, and what the view shows from them and the search (the
 * photos in their groups, the count and the empty text). The view
 * (map-art-page.ts) keeps one and draws it with map-art-page-view.ts.
 *
 * @module map-art/map-art-page-state
 */

import { createShownCheck, type SegmentOption, type ViewShow } from '../views/gallery-filter.js';
import type { PhotoGroup } from './map-art-grouping.js';
import type { GalleryPicture } from './map-art-index.js';
import type { MapSignature } from './map-art-signature.js';
import { groupPictures, type HandGroups, type MapArtSort } from './map-art-sort.js';

/** How large the photos are: the height of their rows */
export type CardSize = 'small' | 'medium' | 'large';

/** The photo size's options */
export const SIZES: readonly SegmentOption<CardSize>[] = [
    { value: 'small', label: 'S', name: 'Small photos' },
    { value: 'medium', label: 'M', name: 'Medium photos' },
    { value: 'large', label: 'L', name: 'Large photos' },
];

/** What the page shows and how; the page replaces it as it changes */
export interface PageState {
    /** What the title says after "Map Art": how many pictures, once known */
    readonly count: string;
    /** The photo size: the player's last choice */
    readonly cardSize: CardSize;
    /** The order of the photos: the player's last choice */
    readonly sort: MapArtSort;
    /** The filter shown, kept when the photos are drawn again after an arrangement */
    readonly filter: ViewShow;
    /** The maps' colour signatures, loaded the first time the photos are sorted by Similar */
    readonly signatures: ReadonlyMap<string, MapSignature> | undefined;
    /** The groups trusted players made by hand, loaded with the signatures and again after each change */
    readonly handGroups: HandGroups | undefined;
}

/** The photos to draw: in their groups, and in one list for the viewer's ‹ › */
export interface ShownPhotos {
    readonly groups: readonly PhotoGroup<GalleryPicture>[];
    readonly listed: readonly GalleryPicture[];
    /** By Similar with the colours in: groups a trusted player can change */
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
 * The state the page starts with each time it shows
 * @param saved - The photo size and order the player chose last time
 * @param saved.cardSize - The photo size
 * @param saved.sort - The order
 * @param loaded - The colours and groups already loaded on an earlier visit
 * @returns The state: every picture, nothing counted yet
 */
export function startPageState(
    saved: { readonly cardSize: CardSize; readonly sort: MapArtSort },
    loaded?: Pick<PageState, 'signatures' | 'handGroups'>,
): PageState {
    return { count: '', filter: 'all', ...saved, signatures: loaded?.signatures, handGroups: loaded?.handGroups };
}

/**
 * What the bar says of the pictures
 * @param shown - How many the page shows
 * @param total - How many players saw
 * @returns e.g. "3 pictures seen in the game", or "2 of 3 pictures" while the search or filter leaves some out
 */
export function describeCount(shown: number, total: number): string {
    const plural = total === 1 ? '' : 's';
    return shown === total ? `${String(total)} picture${plural} seen in the game` : `${String(shown)} of ${String(total)} picture${plural}`;
}

/** The search fields, as typed: the page shows what they find */
export interface PageSearch {
    readonly buy: string;
    readonly pay: string;
}

/**
 * The photos the page shows: those the search and the filter let through,
 * in the chosen order (by Similar, in groups once the colours are in)
 * @param pictures - Every picture, with the sales the search's trades make
 * @param state - The page's state
 * @param search - The search fields: with "All seen", a picture the shops don't sell shows when the Buying field names it
 * @returns The photos, and what to say without any
 */
export function showPhotos(pictures: readonly GalleryPicture[], state: Readonly<PageState>, search: PageSearch): ShownPhotos {
    const show = state.filter;
    const isShown = createShownCheck(show, search);
    const shown = pictures.filter(picture => isShown(picture.name, picture.sales.length > 0));
    const groups = groupPictures(shown, state.sort, { signatures: state.signatures, handGroups: state.handGroups });
    const searched = search.buy.trim() !== '' || search.pay.trim() !== '';
    return {
        groups,
        listed: groups.flatMap(group => group.photos),
        grouped: state.sort === 'similar' && state.signatures !== undefined,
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
