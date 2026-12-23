/**
 * The watchlist dialog: its list and the input on it, and the price alerts
 * of the watched items (ADR-030, ADR-035). Opened from the ⭐ header button;
 * loaded on demand (ADR-021) by favorites-ui.ts: on that click, or after the
 * first data load (prefetch and alert check).
 *
 * @module favorites/favorites-dialog
 */

import { loadOnce } from '../app/load-once.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import { isFlipAlertOn } from '../stores/flip-alert-store.js';
import type { AlertDataSource } from './alert-notifier.js';
import { createAlertTrigger } from './alert-trigger.js';
import { createFavoritesListInput } from './favorites-list-input.js';
import type { FlipAlertContext } from './flip-alerts.js';

/** What the dialog needs */
export interface FavoritesDialogDeps {
    readonly favoritesStore: FavoritesStore;
    /** Item names to suggest while typing an item to watch */
    readonly getItemNames: () => readonly string[];
    /** Called after the watchlist changed (badge and search refresh) */
    readonly onChange: () => void;
    /** Trades and prices the price alerts check, and the refresh they keep going while hidden */
    readonly dataLoader: AlertDataSource;
    /** What the flip alert needs (ADR-044) */
    readonly flipAlert: FlipAlertContext;
}

/** The opened dialog */
export interface FavoritesDialog {
    /** Open the dialog: the watched items and the row that adds one by name */
    readonly open: () => void;
    /** Check the price alerts and the flip alert, e.g. after the shop data changed */
    readonly checkAlerts: () => void;
}

/**
 * Create the watchlist dialog and wire the input on its list
 * @param deps - Store, item names, shop data and change callback
 * @returns The dialog's opener and alert check
 */
export function createFavoritesDialog(deps: FavoritesDialogDeps): FavoritesDialog {
    const alerts = createAlertTrigger({
        favoritesStore: deps.favoritesStore,
        dataLoader: deps.dataLoader,
        openWatchlist: () => { open(); },
    });
    const loadFlipAlert = loadOnce(() => import('../app/flip-alert-notifier.js'));
    const listInput = createFavoritesListInput({
        ...deps,
        onAlertSettingsChange: alerts.check,
    });
    const content = document.querySelector('.favorites-content');
    content?.addEventListener('click', listInput.handleClick);
    content?.addEventListener('keydown', (event) => { if (event instanceof KeyboardEvent) { listInput.handleKeydown(event); } });

    function open(): void {
        openDialog('favorites-dialog', listInput.open);
    }

    /** The flip alert (ADR-044) rides on this check: this code is loaded after every first data load, so the page itself needs nothing more */
    function checkFlipAlert(): void {
        if (!isFlipAlertOn()) { return; }
        // A failed load is retried at the next data change
        loadFlipAlert().then(({ checkFlipAlert: check }) => { check(deps.flipAlert); }).catch(() => { /* see above */ });
    }

    return { open, checkAlerts: () => { alerts.check(); checkFlipAlert(); } };
}
