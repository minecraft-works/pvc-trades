/**
 * Interactive map controls for the shop map dialog:
 * - Fullscreen toggle (filling the entire viewport, with Escape to exit)
 * - Live cursor coordinates on mouse hover (and tap-to-show on touch)
 * - Contextual right-click / touch long-press copy menu (ground, shop, art,
 *   collectable, place, player) using the shared context-menu popup.
 *
 * @module map/shop-map-controls-view
 */

import type * as L from 'leaflet';
import { html, type TemplateResult } from 'lit-html';

import type { BookmarkDraft, BookmarkItem } from '../bookmarks/bookmark-item.js';
import { CONTEXT_MENU } from '../constants/thresholds.js';
import { copyText } from '../dialogs/copy-dialog.js';
import { createMenuPopup, type MenuPosition } from '../rendering/context-menu-popup.js';
import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { replaceContent } from '../rendering/render.js';
import { onUserMove } from './map-camera.js';
import { bookmarkDraftFromTarget, buildMapCopyActions, formatCursorCoords, formatDualCursorCoords, isWithinHitRadius, type MapContextTarget, type MapCopyAction, targetFromResultShop } from './map-context-actions.js';
import { fromLeafletCoordsRelative } from './map-math.js';
import type { ResultShop } from './result-shops.js';
import { type MapContextInfoDeps, mapContextInfoTemplate } from './shop-map-info.js';
import type { ShopMapPlayers } from './shop-map-players.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';

/** Fullscreen CSS class applied to `#map-dialog` */
const FULLSCREEN_CLASS = 'map-dialog--fullscreen';
/** Selector for markers associated with a shop/place */
const SHOP_OR_PLACED_SELECTOR = '.shop-dot-marker, .placed-marker';

/** Shared popup for map context menus */
const mapMenuPopup = createMenuPopup();

/** Currently selected item on this map and its viewport point, for forgiving long-press / right-click */
export interface SelectedMapTarget {
    readonly target: MapContextTarget;
    readonly point: { readonly x: number; readonly y: number };
}

/** Options for {@link bindMapControls} */
export interface MapControlsOptions {
    readonly map: L.Map;
    readonly dialog: HTMLDialogElement;
    /** Pane holding the map container and its player edge markers (defaults to `dialog`) */
    readonly pane?: HTMLElement | undefined;
    readonly container: HTMLElement;
    readonly coords: HTMLElement;
    readonly fullscreenButton: HTMLButtonElement | null | undefined;
    /** Called after fullscreen toggles so a secondary pane can invalidate its size */
    readonly onFullscreenChange?: (() => void) | undefined;
    readonly worldId: string;
    readonly center: CenterTile;
    readonly signal: AbortSignal;
    /** Look up the active players layer (may change when the Players layer toggles) */
    readonly getPlayers: () => ShopMapPlayers;
    /** Look up a marker's ResultShop from its DOM element */
    readonly getMarkerShop: (element: Element) => ResultShop | undefined;
    /** Look up a bookmark on this map by its id */
    readonly getBookmark?: ((id: string) => BookmarkItem | undefined) | undefined;
    /** Look up the currently selected target and its viewport screen point */
    readonly getSelectedTarget?: (() => SelectedMapTarget | undefined) | undefined;
    /** Callbacks and lookups for entity info & actions inside the context menu */
    readonly contextInfo?: MapContextInfoDeps | undefined;
    /** Restore the resting coordinates label (selected shop/player, or hidden) */
    readonly restoreCoords: () => void;
    /** Called when a marker or ground is right-clicked / long-pressed */
    readonly onBeforeOpenMenu?: () => void;
    /** Open the Bookmarks dialog prefilled with the right-clicked location */
    readonly onAddBookmark?: ((draft: BookmarkDraft) => void) | undefined;
}

/** Public API returned by {@link bindMapControls} */
export interface MapControls {
    /** Open the contextual copy menu for a specific shop/placed marker */
    readonly openForShop: (shop: ResultShop, position: MenuPosition) => void;
    /** Exit fullscreen mode if active */
    readonly exitFullscreen: () => void;
}

/**
 * Icon template for a map copy action
 * @param name - Action icon name
 * @returns SVG icon template
 */
function actionIcon(name: MapCopyAction['icon']): TemplateResult {
    if (name === 'pin') { return icon('pin'); }
    return extraIcon(name);
}

/**
 * Open the contextual info & copy menu for a map target
 * @param host - Dialog, container and optional bookmark/info callbacks
 * @param target - What was right-clicked or long-pressed
 * @param position - Viewport coordinates where the menu opens
 */
function openMapContextMenu(
    host: Pick<MapControlsOptions, 'dialog' | 'container' | 'onAddBookmark' | 'contextInfo'>,
    target: MapContextTarget,
    position: MenuPosition,
): void {
    const { dialog, container, onAddBookmark, contextInfo } = host;
    const actions = buildMapCopyActions(target);
    const draft = onAddBookmark ? bookmarkDraftFromTarget(target) : undefined;
    mapMenuPopup.open({
        position,
        label: 'Map actions',
        restoreFocusTo: container,
        host: dialog.matches(':modal') ? dialog : undefined,
        content: (close, signal) => {
            const closeFirst = (): void => { if (!signal.aborted) { close(true); } };
            const copy = async (text: string, label: string, button: HTMLElement): Promise<void> => {
                if (!await copyText(text, { label, beforeFallback: closeFirst })) { return; }
                replaceContent(button, html`${extraIcon('check')}<span>Copied</span>`);
                setTimeout(closeFirst, CONTEXT_MENU.COPY_FEEDBACK_MS);
            };
            const onCopy = (action: MapCopyAction) => (event: Event): void => {
                if (event.currentTarget instanceof HTMLElement) {
                    const what = `${action.kind.charAt(0).toUpperCase()}${action.kind.slice(1)}`;
                    void copy(action.text, what, event.currentTarget);
                }
            };
            const addBookmark = (): void => {
                closeFirst();
                if (draft && onAddBookmark) { onAddBookmark(draft); }
            };
            return html`
                ${mapContextInfoTemplate(target, contextInfo, closeFirst)}
                <div class="context-menu-heading" aria-hidden="true">Copy</div>
                <div class="context-menu-actions" role="none">
                    ${actions.map(action => html`<button type="button" role="menuitem" class="context-menu-icon" data-copy=${action.kind} title=${action.label} aria-label=${action.label} @click=${onCopy(action)}>${actionIcon(action.icon)}<span>${action.caption}</span></button>`)}
                </div>
                ${draft ? html`<div class="context-menu-heading" aria-hidden="true">Bookmark</div>
                <div class="context-menu-actions" role="none">
                    <button type="button" role="menuitem" class="context-menu-icon" data-action="add-bookmark" title="Add bookmark here" aria-label="Add bookmark here" @click=${addBookmark}>${icon('bookmark')}<span>Add</span></button>
                </div>` : ''}
            `;
        },
    });
}

/**
 * Set up the fullscreen toggle button and Escape-to-exit listener
 * @param options - Map, dialog, button and abort signal
 * @returns Function to exit fullscreen
 */
function setupFullscreen(options: Pick<MapControlsOptions, 'map' | 'dialog' | 'fullscreenButton' | 'onFullscreenChange' | 'signal'>): () => void {
    const { map, dialog, fullscreenButton, onFullscreenChange, signal } = options;
    if (!fullscreenButton) { return () => { /* secondary pane shares the primary fullscreen button */ }; }
    let isFullscreen = dialog.classList.contains(FULLSCREEN_CLASS);

    const apply = (active: boolean): void => {
        isFullscreen = active;
        dialog.classList.toggle(FULLSCREEN_CLASS, active);
        dialog.toggleAttribute('data-locks-page', active && !dialog.matches(':modal'));
        fullscreenButton.setAttribute('aria-pressed', active ? 'true' : 'false');
        const label = active ? 'Exit fullscreen' : 'Enter fullscreen';
        fullscreenButton.setAttribute('aria-label', label);
        fullscreenButton.title = label;
        replaceContent(fullscreenButton, extraIcon(active ? 'compress' : 'expand'));
        map.invalidateSize({ animate: false });
        onFullscreenChange?.();
    };

    apply(isFullscreen);
    fullscreenButton.addEventListener('click', () => { apply(!isFullscreen); }, { signal });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !isFullscreen) { return; }
        event.preventDefault();
        event.stopImmediatePropagation();
        apply(false);
    }, { capture: true, signal });
    dialog.addEventListener('close', () => { if (isFullscreen) { apply(false); } }, { signal });

    return () => { if (isFullscreen) { apply(false); } };
}

/**
 * Convert a Leaflet LatLng to Minecraft block `{ x, z }`
 * @param latLng - Leaflet coordinates
 * @param center - Map centre tile
 * @returns Minecraft block coordinates
 */
function toBlockCoords(latLng: L.LatLng, center: CenterTile): { readonly x: number; readonly z: number } {
    return fromLeafletCoordsRelative(latLng.lat, latLng.lng, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
}

/**
 * Show live cursor coordinates on mouse hover and tapped coordinates on touch
 * @param options - Map, coords element, world, center and restore callback
 */
function setupCursorCoords(options: Pick<MapControlsOptions, 'map' | 'dialog' | 'coords' | 'worldId' | 'center' | 'restoreCoords'>): void {
    const { map, dialog, coords, worldId, center, restoreCoords } = options;
    let dragging = false;
    const showAt = (latLng: L.LatLng): void => {
        const { x, z } = toBlockCoords(latLng, center);
        const isDouble = dialog.classList.contains('map-dialog--double');
        const text = isDouble ? formatDualCursorCoords(worldId, x, z) : formatCursorCoords(worldId, x, z);
        if (coords.textContent !== text) { coords.textContent = text; }
        coords.classList.remove('hidden');
    };
    map.on('dragstart', () => { dragging = true; });
    map.on('dragend', () => { dragging = false; });
    map.on('mousemove', (event: L.LeafletMouseEvent) => { if (!dragging) { showAt(event.latlng); } });
    map.on('mouseout', () => {
        if (!globalThis.matchMedia('(pointer: coarse)').matches) { restoreCoords(); }
    });
    map.on('click', (event: L.LeafletMouseEvent) => {
        // Touch counterpart for hover: tapping the map ground shows that spot's coordinates
        const isTouch = globalThis.matchMedia('(pointer: coarse)').matches;
        if (isTouch) { showAt(event.latlng); }
    });
}

function bookmarkIdFrom(element: Element): string | undefined {
    const direct = element.closest<HTMLElement>('[data-bookmark-id]')?.dataset['bookmarkId'];
    if (direct !== undefined) { return direct; }
    return element.closest('.bookmark-map-marker')?.querySelector<HTMLElement>('[data-bookmark-id]')?.dataset['bookmarkId'];
}

function resolveDirectElementTarget(options: MapControlsOptions, element: Element): MapContextTarget | undefined {
    const bookmarkId = bookmarkIdFrom(element);
    if (bookmarkId !== undefined) {
        const bookmark = options.getBookmark?.(bookmarkId);
        if (bookmark) { return { kind: 'bookmark', bookmark }; }
    }
    const playerName = element.closest<HTMLElement>('[data-player]')?.dataset['player'];
    const player = playerName === undefined ? undefined : options.getPlayers().getPlayer(playerName);
    if (player) { return { kind: 'player', ...player }; }
    const markerElement = element.closest(SHOP_OR_PLACED_SELECTOR);
    const shop = markerElement ? options.getMarkerShop(markerElement) : undefined;
    return shop ? targetFromResultShop(shop) : undefined;
}

/**
 * Resolve what map target lies under a DOM element, or fall back to selected item / ground
 * @param options - Map controls options
 * @param target - Event target element
 * @param position - Viewport pointer coordinates
 * @returns Contextual map target
 */
function resolveTarget(options: MapControlsOptions, target: EventTarget | null, position: MenuPosition): MapContextTarget {
    if (target instanceof Element) {
        const direct = resolveDirectElementTarget(options, target);
        if (direct) { return direct; }
    }
    const selected = options.getSelectedTarget?.();
    if (selected) {
        const onSelectedTooltip = target instanceof Element && target.closest('.map-shop-tooltip--selected') !== null;
        if (onSelectedTooltip || isWithinHitRadius(position, selected.point)) {
            return selected.target;
        }
    }
    const rect = options.container.getBoundingClientRect();
    const latLng = options.map.containerPointToLatLng([position.x - rect.left, position.y - rect.top]);
    const { x, z } = toBlockCoords(latLng, options.center);
    return { x, z, kind: 'ground', world: options.worldId };
}

/**
 * Whether an event target lies inside the map container or on a player marker
 * @param container - Map container element
 * @param target - DOM event target
 * @returns True when the target belongs to the map
 */
function isInMap(container: HTMLElement, target: EventTarget | null): boolean {
    return target instanceof Node && (container.contains(target) || (target instanceof Element && target.closest('[data-player]') !== null));
}

/**
 * Bind right-click and stable single-touch long-press context menu on the map.
 * Cancels and suppresses long-press during multi-touch, panning, zooming, or finger movement.
 * @param options - Map controls options
 */
function setupContextMenu(options: MapControlsOptions): void {
    const { map, dialog, container, signal } = options;
    const scope = options.pane ?? dialog;
    const activeTouches = new Set<number>();
    let longPressTimer: ReturnType<typeof setTimeout> | undefined;
    let trackedPointer: number | undefined;
    let start: MenuPosition = { x: 0, y: 0 };
    let longPressed = false;
    let gestureRejected = false;

    const cancelLongPress = (): void => {
        clearTimeout(longPressTimer);
        longPressTimer = undefined;
    };
    const rejectGesture = (): void => {
        if (activeTouches.size === 0 && longPressTimer === undefined) { return; }
        gestureRejected = true;
        trackedPointer = undefined;
        cancelLongPress();
    };
    const openAt = (target: EventTarget | null, position: MenuPosition): void => {
        options.onBeforeOpenMenu?.();
        openMapContextMenu(options, resolveTarget(options, target, position), position);
    };

    scope.addEventListener('contextmenu', (event) => {
        if (event.defaultPrevented || !isInMap(container, event.target)) { return; }
        event.preventDefault();
        if (longPressed || gestureRejected || activeTouches.size > 1) { return; }
        if (longPressTimer) { cancelLongPress(); longPressed = true; }
        openAt(event.target, { x: event.clientX, y: event.clientY });
    }, { signal });

    scope.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'touch') {
            longPressed = false;
            gestureRejected = false;
            return;
        }
        activeTouches.add(event.pointerId);
        if (activeTouches.size > 1 || gestureRejected) { rejectGesture(); return; }
        longPressed = false;
        if (!isInMap(container, event.target)) { return; }
        const pressedTarget = event.target;
        trackedPointer = event.pointerId;
        start = { x: event.clientX, y: event.clientY };
        longPressTimer = setTimeout(() => {
            if (gestureRejected || activeTouches.size !== 1 || trackedPointer !== event.pointerId) { return; }
            longPressTimer = undefined;
            longPressed = true;
            openAt(pressedTarget, start);
        }, CONTEXT_MENU.LONG_PRESS_MS);
    }, { capture: true, signal });

    scope.addEventListener('touchstart', (event) => {
        if (event.touches.length > 1) { rejectGesture(); }
    }, { capture: true, passive: true, signal });

    scope.addEventListener('pointermove', (event) => {
        if (event.pointerType !== 'touch' || event.pointerId !== trackedPointer || !longPressTimer) { return; }
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > CONTEXT_MENU.LONG_PRESS_TOLERANCE_PX) {
            rejectGesture();
        }
    }, { capture: true, signal });

    const onTouchEnd = (event: PointerEvent): void => {
        if (event.pointerType !== 'touch') { return; }
        activeTouches.delete(event.pointerId);
        if (event.pointerId === trackedPointer) {
            trackedPointer = undefined;
            cancelLongPress();
        }
        if (activeTouches.size === 0) { gestureRejected = false; }
    };
    for (const type of ['pointerup', 'pointercancel'] as const) {
        scope.addEventListener(type, onTouchEnd, { capture: true, signal });
    }
    const stopUserMove = onUserMove(map, rejectGesture);
    signal.addEventListener('abort', stopUserMove, { once: true });
}

/**
 * Attach fullscreen toggle, live cursor coordinates, and contextual copy menu to a map session
 * @param options - Map, elements, world, center and callbacks
 * @returns Controls handle
 */
export function bindMapControls(options: MapControlsOptions): MapControls {
    const exitFullscreen = setupFullscreen(options);
    setupCursorCoords(options);
    setupContextMenu(options);
    return {
        openForShop(shop, position) {
            openMapContextMenu(options, targetFromResultShop(shop), position);
        },
        exitFullscreen,
    };
}
