/**
 * Emissive bookmark markers on the Leaflet map: rendered in their own layer
 * (above shop dots, never hidden by shop-dot overlap clustering), filtered to
 * the viewed world, with persistent tooltip on the selected bookmark, plus
 * focus helpers for bookmarks and placed targets opened in the in-page Map view.
 *
 * @module map/shop-map-bookmarks-view
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { bookmarkCoordsInWorld, bookmarkDisplayLabel, type BookmarkItem } from '../bookmarks/bookmark-item.js';
import { icon } from '../rendering/icons.js';
import { renderToElement } from '../rendering/render.js';
import type { MapPlace } from '../views/map-entry.js';
import { leaflet } from './leaflet.js';
import { moveAsApp } from './map-camera.js';
import { toLeafletCoordsRelative } from './map-math.js';
import { type PlacedMark, type ResultShop, type ShopPosition, toShopWithoutResults } from './result-shops.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';
import { getWorldDisplayName, getWorldId } from './worlds.js';

const BOOKMARK_ICON_SIZE = 22;
const Z_BOOKMARK = 5000;
const Z_SELECTED_BOOKMARK = 10_000;

/** What an item's "Show on map" action focuses in the in-page Map view */
export type MapFocusTarget =
    | { readonly kind: 'shop'; readonly shop: ShopPosition }
    | { readonly kind: 'bookmark'; readonly bookmark: BookmarkItem }
    | { readonly kind: 'places'; readonly places: readonly MapPlace[]; readonly draw?: PlacedMark['draw'] | undefined };

/** Options for {@link addBookmarkMarkers} */
export interface BookmarkMarkersOptions {
    readonly worldId: string;
    readonly center: CenterTile;
    readonly bookmarks: readonly BookmarkItem[];
    readonly selectedBookmarkId?: string | undefined;
    readonly onBookmarkClick: (bookmark: BookmarkItem) => void;
}

/** Live bookmark markers layer with selection, tooltip persistence and hit-point lookup */
export interface BookmarkMapLayer {
    readonly select: (id: string | undefined, pan?: boolean) => void;
    readonly getBookmark: (id: string) => BookmarkItem | undefined;
    readonly pointOf: (id: string) => { readonly x: number; readonly y: number } | undefined;
    readonly remove: () => void;
}

interface BookmarkEntry {
    readonly bookmark: BookmarkItem;
    readonly marker: L.Marker;
    readonly tooltip: () => HTMLElement;
}

function bindBookmarkTooltip(entry: BookmarkEntry, permanent: boolean): void {
    const half = BOOKMARK_ICON_SIZE / 2;
    entry.marker.unbindTooltip();
    entry.marker.bindTooltip(entry.tooltip, {
        permanent,
        className: permanent ? 'map-shop-tooltip map-shop-tooltip--selected' : 'map-shop-tooltip',
        direction: 'top',
        offset: [0, -half],
    });
    if (permanent) { entry.marker.openTooltip(); }
}

/**
 * Add glowing emissive bookmark icon markers for bookmarks in `worldId`
 * @param map - Leaflet map
 * @param options - World, centre tile, bookmarks, optional selected id and click callback
 * @returns Layer controller for selection, lookup and cleanup
 */
export function addBookmarkMarkers(map: L.Map, options: BookmarkMarkersOptions): BookmarkMapLayer {
    const { worldId, center, bookmarks, selectedBookmarkId, onBookmarkClick } = options;
    const layer = leaflet().layerGroup().addTo(map);
    const half = BOOKMARK_ICON_SIZE / 2;
    const entries = new Map<string, BookmarkEntry>();
    let selectedId: string | undefined = selectedBookmarkId;

    for (const bookmark of bookmarks) {
        const spot = bookmarkCoordsInWorld(bookmark, worldId);
        if (!spot) { continue; }
        const { lat, lng } = toLeafletCoordsRelative(spot.x, spot.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
        const isSelected = bookmark.id === selectedBookmarkId;
        const pinStyle = `--bm-color: ${bookmark.color}`;
        const pin = renderToElement(html`<span class="bookmark-map-pin" data-bookmark-id=${bookmark.id} style=${pinStyle}>${icon('bookmark')}</span>`);
        const markerIcon = leaflet().divIcon({
            className: isSelected ? 'bookmark-map-marker bookmark-map-marker--selected' : 'bookmark-map-marker',
            html: pin,
            iconSize: [BOOKMARK_ICON_SIZE, BOOKMARK_ICON_SIZE],
            iconAnchor: [half, half],
        });
        const label = bookmarkDisplayLabel(bookmark);
        const tooltipContent = (bookmark.label ?? '').trim() === ''
            ? html`<strong>${spot.x}, ${spot.y}, ${spot.z}</strong>`
            : html`<strong>${label}</strong> · ${spot.x}, ${spot.y}, ${spot.z}`;
        const resolved = spot.isLinked ? { ...bookmark, x: spot.x, y: spot.y, z: spot.z, world: spot.world } : bookmark;
        const marker = leaflet().marker([lat, lng], {
            icon: markerIcon,
            keyboard: false,
            zIndexOffset: isSelected ? Z_SELECTED_BOOKMARK : Z_BOOKMARK,
        });
        const entry: BookmarkEntry = { marker, bookmark: resolved, tooltip: () => renderToElement(tooltipContent) };
        bindBookmarkTooltip(entry, isSelected);
        marker.on('click', () => { onBookmarkClick(resolved); });
        layer.addLayer(marker);
        entries.set(bookmark.id, entry);
    }

    return {
        select(id, pan = false) {
            if (selectedId !== undefined && selectedId !== id) {
                const previous = entries.get(selectedId);
                if (previous) {
                    previous.marker.getElement()?.classList.remove('bookmark-map-marker--selected');
                    previous.marker.setZIndexOffset(Z_BOOKMARK);
                    bindBookmarkTooltip(previous, false);
                }
            }
            selectedId = id;
            if (id === undefined) { return; }
            const next = entries.get(id);
            if (!next) { return; }
            next.marker.getElement()?.classList.add('bookmark-map-marker--selected');
            next.marker.setZIndexOffset(Z_SELECTED_BOOKMARK);
            bindBookmarkTooltip(next, true);
            if (pan) { moveAsApp(map, () => map.panTo(next.marker.getLatLng())); }
        },
        getBookmark: id => entries.get(id)?.bookmark,
        pointOf(id) {
            const entry = entries.get(id);
            const point = entry ? map.latLngToContainerPoint(entry.marker.getLatLng()) : undefined;
            const rect = point ? map.getContainer().getBoundingClientRect() : undefined;
            return point && rect ? { x: rect.left + point.x, y: rect.top + point.y } : undefined;
        },
        remove() { layer.remove(); entries.clear(); },
    };
}

/** Context needed to select a bookmark marker on the map */
export interface BookmarkSelectContext {
    readonly state: {
        selected: unknown;
        player: string | undefined;
        bookmark: BookmarkItem | undefined;
        readonly session: {
            readonly markers: { deselect: () => void };
            readonly players: { select: (name: string | undefined) => void };
            readonly bookmarks: BookmarkMapLayer | undefined;
        } | undefined;
    };
    readonly elements: { readonly dialog: HTMLElement; readonly coords: HTMLElement };
    readonly doubleMap: { readonly deselect: () => void; readonly selectBookmark: (id: string | undefined, pan?: boolean) => void };
}

/**
 * Select a bookmark marker on the map: highlight it, keep its short tooltip
 * visible, show its coordinates at the bottom, and optionally pan to it.
 * @param context - Dialog state, elements and double-map controller
 * @param bookmark - Selected bookmark
 * @param pan - Pan the map to the bookmark (true on map click)
 */
export function selectMapBookmark(context: BookmarkSelectContext, bookmark: BookmarkItem, pan = false): void {
    const { state, elements, doubleMap } = context;
    state.selected = undefined;
    state.player = undefined;
    state.bookmark = bookmark;
    state.session?.markers.deselect();
    state.session?.players.select(undefined);
    doubleMap.deselect();
    state.session?.bookmarks?.select(bookmark.id, pan);
    doubleMap.selectBookmark(bookmark.id, pan);
    elements.coords.textContent = `${getWorldDisplayName(bookmark.world)}: ${String(bookmark.x)}, ${String(bookmark.y)}, ${String(bookmark.z)}`;
    elements.coords.classList.remove('hidden');
}

/**
 * Ensure a focused bookmark is included in the displayed bookmarks without changing
 * layer settings: when the Bookmarks layer is off, only the focused bookmark is shown.
 * @param bookmarks - Active layer bookmarks (undefined when layer is off)
 * @param target - Focused bookmark
 * @returns Bookmarks to draw
 */
export function mergeFocusedBookmark(bookmarks: readonly BookmarkItem[] | undefined, target: BookmarkItem): readonly BookmarkItem[] {
    if (!bookmarks || bookmarks.length === 0) { return [target]; }
    return bookmarks.some(item => item.id === target.id) ? bookmarks : [...bookmarks, target];
}

function spotKey(place: { readonly x: number; readonly y: number; readonly z: number; readonly world: string }): string {
    return `${String(place.x)},${String(place.y)},${String(place.z)},${getWorldId(place.world)}`;
}

/**
 * Ensure clicked placed items (collectables, map art) are included on the Map view
 * without changing layer settings: when their gallery layer is off, only the clicked
 * places are added; when on, duplicates at the same spot are replaced by the focused mark.
 * @param existing - Active gallery layers' placed marks
 * @param places - Clicked places
 * @param draw - Optional icon drawer
 * @returns Merged placed marks and the focused marks
 */
export function mergeFocusedPlaces(
    existing: readonly ResultShop[] | undefined,
    places: readonly MapPlace[],
    draw?: PlacedMark['draw'],
): { readonly placed: readonly ResultShop[]; readonly focused: readonly ResultShop[] } {
    const focused = places.map((place): ResultShop => ({
        ...toShopWithoutResults({ ...place, shopName: place.title, shopOwner: undefined }),
        kind: 'place' as const,
        ...(draw && { draw }),
        ...(place.noun && { noun: place.noun }),
    }));
    const focusedKeys = new Set(focused.map(spotKey));
    const kept = (existing ?? []).filter(item => !focusedKeys.has(spotKey(item)));
    return { placed: [...focused, ...kept], focused };
}
