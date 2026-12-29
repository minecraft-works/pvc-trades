/**
 * The Map view (ADR-058): the results map, opened in the page in place of the
 * trades (never as a modal). Fitted to the results (its tab) or focused on a
 * clicked trade, shop, bookmark, collectable, or map art piece while keeping
 * every active layer untouched (when the clicked item's own layer is off, only
 * the clicked item is shown alongside the other active layers).
 *
 * History is symmetric across Back and Forward:
 * - Going Back returns to the exact previous view & item (and reopens
 *   `#bookmarks-dialog` focused on the bookmark when opened from there).
 * - Going Forward closes any open modal dialog and restores the focused item
 *   on the Map view.
 * - Escape does not leave the Map view.
 *
 * @module app/map-view-setup
 */

import { DIALOG_IDS, SELECTORS } from '../constants/selectors.js';
import { VIEW_TIMING } from '../constants/thresholds.js';
import { giveWay, openDialog } from '../dialogs/dialog-utilities.js';
import type { ShopPosition } from '../map/result-shops.js';
import type { MapFocusTarget } from '../map/shop-map-bookmarks-view.js';
import { bookmarksStore } from '../stores/bookmarks-store.js';
import { searchScopeStore } from '../stores/index.js';
import { canonicalJson, mapDraw, type MapSearch } from '../views/map-draw.js';
import { countShops, shopSetKey } from '../views/views.js';
import type { App } from './app.js';
import { openCartDialog } from './cart-setup.js';
import { readSearchFields } from './dom.js';
import { getDistanceOrigin } from './nearby-setup.js';

/** Stored on the history entry before `#map` so Back reopens the dialog that opened the map */
export interface ReturnDialogState {
    readonly dialogId: string;
    readonly bookmarkId?: string | undefined;
}

/** Target queued right before switching to the Map view via `openInMapView` */
let pendingTarget: { readonly id: number; readonly target: MapFocusTarget } | undefined;
/** Targets opened in this session, keyed by id stored in `history.state.mapTargetId` for Forward/Back */
const targetsById = new Map<number, MapFocusTarget>();
let nextTargetId = 0;

/**
 * Read a field from `history.state` safely when it is an object
 * @param state - History state value
 * @returns Plain record or undefined
 */
function stateRecord(state: unknown): Readonly<Record<string, unknown>> | undefined {
    return typeof state === 'object' && state !== null ? (state as Readonly<Record<string, unknown>>) : undefined;
}

/**
 * Read `returnTo` metadata from a history state object
 * @param state - History state value
 * @returns Return dialog info, or undefined
 */
function readReturnDialog(state: unknown): ReturnDialogState | undefined {
    const raw = stateRecord(state)?.['returnTo'];
    const rec = stateRecord(raw);
    if (typeof rec?.['dialogId'] !== 'string') { return undefined; }
    const bookmarkId = typeof rec['bookmarkId'] === 'string' ? rec['bookmarkId'] : undefined;
    return { dialogId: rec['dialogId'], ...(bookmarkId !== undefined && { bookmarkId }) };
}

/**
 * Read `mapTargetId` from a history state object and resolve the cached target
 * @param state - History state value
 * @returns Focused target if known in this session
 */
function readMapTarget(state: unknown): MapFocusTarget | undefined {
    const id = stateRecord(state)?.['mapTargetId'];
    return typeof id === 'number' ? targetsById.get(id) : undefined;
}

/**
 * The search now, as the map draws it
 * @param app - The app's handlers
 * @returns Current map search signature
 */
function currentSearch(app: App): MapSearch {
    const { buy, pay } = readSearchFields();
    const scope = searchScopeStore.get();
    return {
        query: canonicalJson([buy.trim(), pay.trim(), scope]),
        shops: shopSetKey(app.renderer.getResults().map(result => result.trade)),
        around: scope.nearby ? canonicalJson(getDistanceOrigin()) : '',
    };
}

/**
 * Close any open modal dialog, preserving its focused control for reopening
 */
function closeOpenModals(): void {
    for (const open of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) {
        if (open.matches(':modal')) { giveWay(open); }
    }
}

/**
 * Stamp `returnTo` onto the current history entry before pushing `#map`
 * @param returnTo - Dialog to reopen on Back
 */
function markReturnDialog(returnTo: ReturnDialogState): void {
    const current = stateRecord(history.state);
    history.replaceState({ ...current, returnTo }, '', globalThis.location.href);
}

/**
 * Clear `returnTo` from the current history entry when the user manually
 * dismisses a reopened dialog (not when Forward navigates away)
 * @param dialogId - Dialog that just closed
 */
function clearReturnDialogOnManualClose(dialogId: string): void {
    const dialog = document.querySelector<HTMLDialogElement>(`#${dialogId}`);
    if (!dialog) { return; }
    dialog.addEventListener('close', () => {
        if (readReturnDialog(history.state)?.dialogId !== dialogId) { return; }
        const current = stateRecord(history.state);
        if (!current) { return; }
        const rest: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(current)) {
            if (key !== 'returnTo') { rest[key] = value; }
        }
        history.replaceState(rest, '', globalThis.location.href);
    }, { once: true });
}

/**
 * Reopen the modal dialog that opened the Map view when the user presses Back
 * @param app - The app's handlers
 * @param returnTo - Stored return dialog metadata
 */
function reopenReturnDialog(app: App, returnTo: ReturnDialogState): void {
    if (returnTo.dialogId === DIALOG_IDS.BOOKMARKS) {
        if (returnTo.bookmarkId === undefined) {
            app.bookmarksUI.open();
        } else {
            app.bookmarksUI.openAt(returnTo.bookmarkId);
        }
    } else if (returnTo.dialogId === DIALOG_IDS.CART) {
        openCartDialog(app, false);
    } else {
        openDialog(returnTo.dialogId);
    }
    clearReturnDialogOnManualClose(returnTo.dialogId);
}

/**
 * Open a shop, bookmark, or placed item(s) directly in the in-page Map view
 * (never as a modal), preserving layer settings and keeping Back/Forward symmetric
 * @param app - The app's handlers
 * @param target - Item to focus on the map
 * @param returnTo - Optional dialog to reopen on Back
 */
export function openInMapView(app: App, target: MapFocusTarget, returnTo?: ReturnDialogState): void {
    if (returnTo !== undefined) {
        markReturnDialog(returnTo);
    }
    closeOpenModals();
    const id = ++nextTargetId;
    targetsById.set(id, target);
    if (app.views.current() === 'map') {
        app.views.step({ mapTargetId: id });
        app.shopMapDialog.showResultsView({ target, keep: false });
        return;
    }
    pendingTarget = { id, target };
    app.views.show('map', target.kind === 'shop' ? target.shop : undefined);
}

/**
 * Enable the Map view's tab: call after the first data load
 * @param app - The app's handlers
 */
export function startMapView(app: App): void {
    const dialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    if (!dialog) { return; }
    let refresh: ReturnType<typeof setTimeout> | undefined;
    /** What the map drew for last */
    let drawn: MapSearch | undefined;
    const shown = (): boolean => app.views.current() === 'map';
    const draw = (shop?: ShopPosition, stay = false, target?: MapFocusTarget): void => {
        const now = currentSearch(app);
        const keep = !target && (stay || mapDraw(drawn, now) !== 'fit');
        drawn = now;
        app.shopMapDialog.showResultsView({ shop, target, keep });
    };
    bookmarksStore.ensureLoaded();
    bookmarksStore.onChange(() => {
        if (shown() && dialog.open) { draw(undefined, true); }
    });
    // Symmetric Back/Forward handling: runs right after views-setup.ts switches views
    globalThis.addEventListener('popstate', () => {
        setTimeout(() => {
            const returnTo = readReturnDialog(history.state);
            if (returnTo) {
                reopenReturnDialog(app, returnTo);
                return;
            }
            if (readMapTarget(history.state)) {
                closeOpenModals();
            }
        }, 0);
    });
    app.views.setCounter('map', countShops);
    app.views.enable('map', {
        show: (shop) => {
            const pending = pendingTarget;
            pendingTarget = undefined;
            if (pending) {
                app.views.note({ mapTargetId: pending.id });
                draw(shop, false, pending.target);
                return;
            }
            // Forward back to a previously opened Map view entry
            const restoredTarget = readMapTarget(history.state);
            draw(shop, false, restoredTarget);
        },
        restore: (entry) => {
            // Back to a dialog opened while already on `#map`: keep the background map still
            if (readReturnDialog(entry)) { return; }
            const restoredTarget = readMapTarget(entry);
            if (restoredTarget) {
                draw(undefined, false, restoredTarget);
                return;
            }
            app.shopMapDialog.restoreResultsView(entry);
        },
        hide: () => {
            clearTimeout(refresh);
            if (dialog.open) { dialog.close(); }
        },
        searched: () => {
            clearTimeout(refresh);
            refresh = setTimeout(() => { if (shown() && mapDraw(drawn, currentSearch(app)) !== 'none') { draw(undefined, true); } }, VIEW_TIMING.MAP_REFRESH_MS);
        },
    });
}
