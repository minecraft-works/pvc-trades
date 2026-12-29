/**
 * Emissive bookmark markers on the Leaflet map: rendered in their own layer
 * (above shop dots, never hidden by shop-dot overlap clustering), filtered to
 * the viewed world, plus selection/focus helpers for bookmarks and placed
 * targets opened in the in-page Map view.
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
import { toLeafletCoordsRelative } from './map-math.js';
import { type PlacedMark, type ResultShop, type ShopPosition, toShopWithoutResults } from './result-shops.js';
import { renderBookmarkInfo } from './shop-map-info.js';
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

/**
 * Add glowing emissive bookmark icon markers for bookmarks in `worldId`
 * @param map - Leaflet map
 * @param options - World, centre tile, bookmarks, optional selected id and click callback
 * @returns LayerGroup holding the bookmark markers
 */
export function addBookmarkMarkers(map: L.Map, options: BookmarkMarkersOptions): L.LayerGroup {
    const { worldId, center, bookmarks, selectedBookmarkId, onBookmarkClick } = options;
    const layer = leaflet().layerGroup().addTo(map);
    const half = BOOKMARK_ICON_SIZE / 2;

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
        const marker = leaflet().marker([lat, lng], {
            icon: markerIcon,
            keyboard: false,
            zIndexOffset: isSelected ? Z_SELECTED_BOOKMARK : Z_BOOKMARK,
        }).bindTooltip(() => renderToElement(tooltipContent), {
            className: 'map-shop-tooltip',
            direction: 'top',
            offset: [0, -half],
        });
        marker.on('click', () => { onBookmarkClick(spot.isLinked ? { ...bookmark, x: spot.x, y: spot.y, z: spot.z, world: spot.world } : bookmark); });
        layer.addLayer(marker);
    }

    return layer;
}

/** Context needed to select a bookmark marker on the map */
export interface BookmarkSelectContext {
    readonly state: {
        selected: unknown;
        player: string | undefined;
        bookmark: BookmarkItem | undefined;
        readonly session: { readonly markers: { deselect: () => void }; readonly players: { select: (name: string | undefined) => void } } | undefined;
    };
    readonly elements: { readonly dialog: HTMLElement; readonly coords: HTMLElement; readonly shopInfo: HTMLElement | null };
    readonly doubleMap: { readonly deselect: () => void };
    readonly onEdit?: ((bookmark: BookmarkItem) => void) | undefined;
    readonly onDisable?: ((bookmark: BookmarkItem) => void) | undefined;
}

/**
 * Show a clicked bookmark's coordinates and quick Edit / Hide actions in `#map-shop-info`
 * @param context - Dialog state, elements, double-map controller and action callbacks
 * @param bookmark - Clicked bookmark
 */
export function selectMapBookmark(context: BookmarkSelectContext, bookmark: BookmarkItem): void {
    const { state, elements, doubleMap, onEdit, onDisable } = context;
    state.selected = undefined;
    state.player = undefined;
    state.bookmark = bookmark;
    state.session?.markers.deselect();
    state.session?.players.select(undefined);
    doubleMap.deselect();
    for (const marker of elements.dialog.querySelectorAll('.bookmark-map-marker--selected')) {
        marker.classList.remove('bookmark-map-marker--selected');
    }
    const targetPin = elements.dialog.querySelector(`.bookmark-map-pin[data-bookmark-id="${CSS.escape(bookmark.id)}"]`);
    targetPin?.closest('.bookmark-map-marker')?.classList.add('bookmark-map-marker--selected');
    elements.coords.textContent = `${getWorldDisplayName(bookmark.world)}: ${String(bookmark.x)}, ${String(bookmark.y)}, ${String(bookmark.z)}`;
    elements.coords.classList.remove('hidden');
    if (elements.shopInfo) {
        renderBookmarkInfo(elements.shopInfo, bookmark, {
            onEdit: (target) => { onEdit?.(target); },
            onDisable: (target) => {
                state.bookmark = undefined;
                onDisable?.(target);
                elements.shopInfo?.classList.add('hidden');
            },
        });
    }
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

/**
 * Deduplication key for a world coordinate spot
 * @param place - Spot coordinates and world
 * @param place.x - X block coordinate
 * @param place.y - Y block coordinate
 * @param place.z - Z block coordinate
 * @param place.world - World name or ID
 * @returns Stable coordinate key
 */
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
