/**
 * What the shop map dialog keeps between its sessions, and what is selected
 * on it: a shop (its pin and details), a player, or nothing (a click on the
 * map's ground); and where the
 * Map view's map looked, so it looks there
 * again when shown again and when Back or Forward returns to an entry
 * (ADR-058). Lazy, with the map.
 *
 * @module map/shop-map-selection-view
 */

import type { BookmarkItem } from '../bookmarks/bookmark-item.js';
import { WORLDS } from '../constants/game.js';
import { extraIcon, type ExtraIconName } from '../rendering/icons-extra.js';
import { replaceContent } from '../rendering/render.js';
import { moveAsApp } from './map-camera.js';
import { targetFromResultShop } from './map-context-actions.js';
import { toLeafletCoordsRelative } from './map-math.js';
import { isAtPlace, type MapLook, type MapViewEntry, placeOf, readMapViewEntry } from './map-view-entry.js';
import { countShopsPerWorld, type ResultShop } from './result-shops.js';
import { describeResults, readMapLook, type ResultsMapView } from './results-map.js';
import type { SelectedMapTarget } from './shop-map-controls-view.js';
import { flyMapTo } from './shop-map-groups.js';
import type { MapElements, MapSession, SessionContent } from './shop-map-session-view.js';
import { TILE_CONFIG } from './tile-loader.js';
import { getWorldDisplayName, getWorldId } from './worlds.js';

/** What the open map shows */
export interface ShownMap {
    readonly elements: MapElements;
    readonly content: SessionContent;
    /** The results it shows the shops of */
    readonly view: ResultsMapView;
    /** The Map view's, in the page; else a modal */
    readonly inPage: boolean;
}

/** What the map dialog keeps between sessions */
export interface MapDialogState {
    /** The open map, set once Leaflet has loaded */
    session: MapSession | undefined;
    /** Aborted when the open map closes: ends the session and its listeners */
    sessionController: AbortController | undefined;
    /** What the results map's world toggle does now, if it shows */
    showNextWorld: (() => void) | undefined;
    /** What the open map shows */
    shown: ShownMap | undefined;
    /** The shop selected on it, if any */
    selected: ResultShop | undefined;
    /** The player selected on it instead, if any */
    player: string | undefined;
    /** The bookmark selected on it instead, if any */
    bookmark: BookmarkItem | undefined;
    /** Where the Map view's map looks, and the shop selected on it: now, or when it last showed */
    last: MapViewEntry;
}

/**
 * Resolve the currently selected entity and its screen point on `session`
 * for forgiving long-press / right-click context menu targeting.
 * @param state - Dialog state
 * @param session - Map session to project coordinates in
 * @returns Selected target and viewport screen point, or undefined
 */
export function resolveSelectedTarget(state: MapDialogState, session: MapSession): SelectedMapTarget | undefined {
    if (state.selected) {
        const point = session.markers.selectedPoint();
        if (point) { return { target: targetFromResultShop(state.selected), point }; }
    }
    if (state.bookmark) {
        const point = session.bookmarks?.pointOf(state.bookmark.id);
        if (point) {
            return { target: { kind: 'bookmark', bookmark: session.bookmarks?.getBookmark(state.bookmark.id) ?? state.bookmark }, point };
        }
    }
    if (state.player !== undefined) {
        const current = session.players.getPlayer(state.player);
        const point = session.players.pointOf(state.player);
        if (current && point) { return { target: { kind: 'player', ...current }, point }; }
    }
    return undefined;
}

/**
 * What the Map view's map shows now, or showed when it last closed (a modal
 * map that took its place leaves it as it was): where it looks and the shop selected
 * @param state - The dialog's state
 * @returns Them, each undefined before it showed
 */
export function readView(state: MapDialogState): MapViewEntry {
    const { shown, session, selected } = state;
    if (shown?.inPage && session) {
        state.last = { look: readMapLook(session.map, shown.content.worldId, shown.content.center), shop: selected && placeOf(selected) };
    }
    return state.last;
}

/**
 * Where the Map view's map looks now, or looked when it last closed
 * @param state - The dialog's state
 * @returns Where, if it showed
 */
export function readLook(state: MapDialogState): MapLook | undefined {
    return readView(state).look;
}

/**
 * Make a shop dot the selected shop: move the pin there and show its details.
 * Any selected player is deselected.
 * @param state - The dialog's state
 * @param shop - Clicked shop
 * @param content - What the map shows: it shows the shop's details
 * @param pan - Bring it into the middle (a click; not when Back returns to it)
 */
export function selectShop(state: MapDialogState, shop: ResultShop, content: SessionContent, pan = true): void {
    const { session } = state;
    state.selected = shop;
    state.player = undefined;
    state.bookmark = undefined;
    session?.bookmarks?.select(undefined);
    session?.players.select(undefined);
    content.showShop(shop);
    if (!session) { return; }
    session.markers.select(shop);
    if (pan) { moveAsApp(session.map, () => session.map.panTo(session.markers.pin.getLatLng())); }
}

/**
 * Select no shop, player, or bookmark: the map's summary shows again, and the persistent tooltip goes
 * (a click on the map's ground, or Back to an entry without a shop)
 * @param state - The dialog's state
 * @param shown - What the map shows
 */
export function deselect(state: MapDialogState, shown: ShownMap): void {
    state.selected = undefined;
    state.player = undefined;
    state.bookmark = undefined;
    state.session?.bookmarks?.select(undefined);
    state.session?.players.select(undefined);
    state.session?.markers.deselect();
    if (shown.inPage) {
        shown.elements.coords.textContent = '';
        shown.elements.coords.classList.add('hidden');
    } else {
        shown.elements.coords.textContent = describeResults(shown.view, shown.content.worldId);
        shown.elements.coords.classList.remove('hidden');
    }
}

/**
 * Restore the resting bottom coordinates label after the pointer leaves the map:
 * selected shop/player coordinates, modal places summary, or hidden on the Map view.
 * @param state - The dialog's state
 * @param elements - Map dialog elements
 */
export function restoreRestingCoords(state: MapDialogState, elements: MapElements): void {
    const { selected, player, bookmark, shown } = state;
    if (selected) {
        elements.coords.textContent = `${getWorldDisplayName(selected.world)}: ${selected.x}, ${selected.y}, ${selected.z}`;
        elements.coords.classList.remove('hidden');
        return;
    }
    if (bookmark) {
        elements.coords.textContent = `${getWorldDisplayName(bookmark.world)}: ${String(bookmark.x)}, ${String(bookmark.y)}, ${String(bookmark.z)}`;
        elements.coords.classList.remove('hidden');
        return;
    }
    if (player !== undefined) {
        const current = state.session?.players.getPlayer(player);
        if (current) {
            elements.coords.textContent = `${getWorldDisplayName(current.world)}: ${Math.round(current.x)}, ${Math.round(current.y)}, ${Math.round(current.z)}`;
            elements.coords.classList.remove('hidden');
            return;
        }
    }
    if (shown && !shown.inPage) {
        elements.coords.textContent = describeResults(shown.view, shown.content.worldId);
        elements.coords.classList.remove('hidden');
        return;
    }
    elements.coords.textContent = '';
    elements.coords.classList.add('hidden');
}

/**
 * Whether the map looks (nearly) where a look says
 * @param state - The dialog's state
 * @param look - The look
 * @returns True within a block and a hundredth of a zoom level
 */
export function looksAt(state: MapDialogState, look: MapLook): boolean {
    const now = readLook(state);
    return now?.worldId === look.worldId && Math.abs(now.zoom - look.zoom) < 0.01 && Math.hypot(now.x - look.x, now.z - look.z) < 1;
}

/**
 * Back or Forward within the Map view: fly to where the entry's map looked,
 * then select its shop (or none)
 * @param state - The dialog's state
 * @param raw - `history.state` of the entry
 * @returns False when the entry's shop has no dot on the map shown (another world): the caller shows it
 */
export function restoreEntry(state: MapDialogState, raw: unknown): boolean {
    const { shown, session } = state;
    if (!shown?.inPage || !session) { return true; }
    const entry = readMapViewEntry(raw);
    const { content } = shown;
    const shop = entry.shop && content.shops.find(each => entry.shop !== undefined && isAtPlace(each, entry.shop) && getWorldId(each.world) === content.worldId);
    if (entry.shop && !shop) { return false; }
    const apply = (): void => {
        if (shop) { selectShop(state, shop, content, false); } else { deselect(state, shown); }
    };
    const { look } = entry;
    if (look?.worldId !== content.worldId || looksAt(state, look)) {
        apply();
        return true;
    }
    session.map.once('moveend', apply);
    flyMapTo(session.map, toLeafletCoordsRelative(look.x, look.z, content.center.tileX, content.center.tileZ, TILE_CONFIG.tileSize), look.zoom);
    return true;
}

/**
 * Icon for the world offered by the map's world switcher button
 * @param worldId - Target world id
 * @returns Icon name
 */
function worldToggleIcon(worldId: string): ExtraIconName {
    if (worldId === WORLDS.NETHER) { return 'worldNether'; }
    if (worldId === WORLDS.END) { return 'worldEnd'; }
    return 'worldOverworld';
}

/**
 * Show the world toggle, offering the world after this one
 * @param toggle - The toggle button (wired once per page to `onClick`)
 * @param shops - Shops shown on the map
 * @param worldId - World shown
 * @param mode - In-page and double-view flags
 * @param mode.inPage - Whether the map is the in-page Map view (always offers switching between Overworld and Nether)
 * @param mode.doubleView - Whether Double view is active (hides the world toggle)
 * @param onClick - Called when the toggle is clicked
 * @returns The world the toggle offers, unless it offers none
 */
export function offerNextWorld(
    toggle: HTMLButtonElement | null,
    shops: readonly ResultShop[],
    worldId: string,
    mode: { readonly inPage: boolean; readonly doubleView: boolean },
    onClick: () => void,
): string | undefined {
    const counted = countShopsPerWorld(shops);
    const worlds = mode.inPage && !mode.doubleView
        ? [
            ...counted,
            ...(['overworld', 'the_nether'] as const)
                .filter(world => !counted.some(entry => entry.world === world))
                .map(world => ({ world, count: 0 })),
        ]
        : counted;
    const next = mode.doubleView ? undefined : worlds[(worlds.findIndex(entry => entry.world === worldId) + 1) % worlds.length];
    const nextWorld = next && next.world !== worldId ? next.world : undefined;
    if (!toggle) { return nextWorld; }
    if (!Object.hasOwn(toggle.dataset, 'initialized')) {
        toggle.dataset['initialized'] = 'true';
        toggle.addEventListener('click', onClick);
    }
    toggle.classList.toggle('hidden', !nextWorld);
    toggle.dataset['world'] = worldId;
    const countLabel = next && next.count > 0 ? ` (${String(next.count)})` : '';
    const label = next ? `Show the ${getWorldDisplayName(next.world)}${countLabel}` : '';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    if (next) {
        replaceContent(toggle, extraIcon(worldToggleIcon(next.world)));
    } else {
        toggle.textContent = '';
    }
    return nextWorld;
}

/**
 * Make the close button close the modal map (once per page); the Map view has none: its tabs, Escape and Back leave it
 * @param dialog - Map dialog
 * @param closeModal - Close the modal
 */
export function setupCloseButton(dialog: HTMLDialogElement, closeModal: () => void): void {
    const closeButton = dialog.querySelector<HTMLElement>('#close-map');
    if (closeButton && !Object.hasOwn(closeButton.dataset, 'initialized')) {
        closeButton.dataset['initialized'] = 'true';
        closeButton.addEventListener('click', () => {
            if (dialog.matches(':modal')) { closeModal(); }
        });
    }
}
