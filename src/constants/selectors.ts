/**
 * Names the code shares with index.html and the styles: CSS classes, selectors and dialog IDs.
 *
 * @module constants/selectors
 */

/** CSS class names used in JavaScript */
export const CSS_CLASSES = {
    CART_EMPTY: 'cart-empty',
    TRADE_ROW: 'trade-row',
} as const;

/** CSS selectors for querying DOM elements */
export const SELECTORS = {
    MAP_DIALOG: '#map-dialog',
    NAV_DIALOG: '#nav-dialog',
    PLAYER_NAME_INPUT: '#player-name-input',
    RECENTER_MAP: '#recenter-map',
    NAV_VIEW_MODE_TOGGLE: '#nav-view-mode-toggle',
    NAV_WORLD_TOGGLE: '#nav-world-toggle',
} as const;

/** Dialog element IDs (without #) */
export const DIALOG_IDS = {
    BOOKMARKS: 'bookmarks-dialog',
    CART: 'cart-dialog',
    FLIPS: 'flips-dialog',
    HELP: 'help-dialog',
    MAP: 'map-dialog',
    NAV: 'nav-dialog',
    RATES: 'rates-dialog',
    SYNC: 'sync-dialog',
} as const;

/**
 * Event openDialog() sends from a dialog it has just shown modally (it bubbles):
 * what shows above the page (the toasts) moves into the new top dialog
 */
export const MODAL_OPENED_EVENT = 'app-modal-opened';

/**
 * A bar at the window's bottom, docked or sticky (a touch screen's "Show N
 * trades" under a field menu, the Arrange bar), marks itself `data-bottom-bar`: the
 * toasts stand above it (rendering/toast-view.ts, ADR-060 §7)
 */
export const BOTTOM_BAR_SELECTOR = '[data-bottom-bar]';
