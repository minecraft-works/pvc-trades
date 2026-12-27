/**
 * Clicks and keys on the trade rows: info icons and trend arrows open the
 * trade details, a row opens its shop on the map, and rows can be selected and walked
 * through with the keyboard.
 *
 * @module app/trade-rows
 */

import { WORLDS } from '../constants/game.js';
import { CSS_CLASSES } from '../constants/selectors.js';
import { mapArtMarks } from '../map-art/map-art-marks.js';
import type { App } from './app.js';
import { focusSearchField, getElement, SEARCH_WANT_ID } from './dom.js';
import { loadOnce } from './load-once.js';

const loadRowFocus = loadOnce(async () => import('../rendering/virtual-list-focus.js'));

/**
 * Set up event delegation for trade row clicks and keyboard access
 * Handles info icon clicks, map dialog opening, and ignores add-to-cart
 * @param app - The app's handlers
 */
export function setupTradeRows(app: App): void {
    const results = getElement('results');
    results.addEventListener('click', (event) => {
        if (!(event.target instanceof HTMLElement)) { return; }
        const target = event.target;
        const row = target.closest<HTMLElement>(`.${CSS_CLASSES.TRADE_ROW}`);
        if (!row) { return; }

        const x = Number.parseInt(row.dataset['x'] ?? '0', 10);
        const y = Number.parseInt(row.dataset['y'] ?? '0', 10);
        const z = Number.parseInt(row.dataset['z'] ?? '0', 10);
        const world = row.dataset['world'] ?? WORLDS.OVERWORLD;

        if (openFromIcon(app, row, target)) { return; }

        // Click on add-to-cart button is handled separately
        if (target.closest('.add-to-cart-btn')) {
            return;
        }

        // Ctrl/Cmd+click toggles the row in the selection, Shift+click selects a range
        if (event.ctrlKey || event.metaKey) {
            app.renderer.selectRow(row, 'toggle');
            return;
        }
        if (event.shiftKey) {
            app.renderer.selectRow(row, 'range');
            return;
        }

        // Click anywhere else on row → modal shop map (same modal as from Collectables), with the clicked trade's item icon
        app.shopMapDialog.openPlaces([{ x, y, z, world, tradeKey: row.dataset['tradeKey'] }]);
    });

    // Shift+click extends a selection: keep the browser from selecting text as well
    results.addEventListener('mousedown', (event) => {
        if (event.shiftKey && event.target instanceof Element && event.target.closest(`.${CSS_CLASSES.TRADE_ROW}`)) {
            event.preventDefault();
        }
    });

    results.addEventListener('keydown', (event) => { handleRowKeydown(app, event); });

    // The roving tab stop and the Home/End/Page keys are loaded when a row first gets the focus;
    // a failed load is tried again on the next focus
    let rowFocusManaged = false;
    const onFirstFocus = (): void => {
        loadRowFocus().then((module) => {
            if (!rowFocusManaged) {
                rowFocusManaged = true;
                results.removeEventListener('focusin', onFirstFocus);
                module.manageRowFocus(results);
            }
        }).catch((error: unknown) => {
            console.warn('Row focus failed:', error);
        });
    };
    results.addEventListener('focusin', onFirstFocus);
}

/**
 * A click on a row's icon: an info icon or trend arrow opens the trade
 * details, the map art icon the pictures large (a greyed one fires no click)
 * @param app - The app's handlers
 * @param row - The trade row
 * @param target - What was clicked
 * @returns True when an icon was clicked
 */
function openFromIcon(app: App, row: HTMLElement, target: HTMLElement): boolean {
    const infoIcon = target.closest('.info-icon, .trend-icon');
    if (infoIcon instanceof HTMLElement) {
        app.tradeDetails.open(row, infoIcon.dataset['info'] === 'result');
        return true;
    }
    if (!target.closest('.map-art-icon')) { return false; }
    mapArtMarks.open(row.dataset['tradeKey'] ?? '');
    return true;
}

/**
 * Keyboard on a focused row: Enter opens the map, arrows move between rows,
 * Esc clears the selection, then (or ↑ on the top row) returns to the search field.
 * Ctrl+Space toggles the row, Shift+arrows extend the selection, Ctrl+A selects all.
 * @param app - The app's handlers
 * @param event - Keydown event in the results
 */
function handleRowKeydown(app: App, event: KeyboardEvent): void {
    const row = event.target;
    if (!(row instanceof HTMLElement) || !row.classList.contains(CSS_CLASSES.TRADE_ROW)) { return; }

    if (event.key === 'Enter') {
        event.preventDefault();
        row.click();
        return;
    }
    if (event.key === '+') {
        event.preventDefault();
        row.querySelector<HTMLElement>('.add-to-cart-btn')?.click();
        return;
    }
    if (handleRowSelectionKey(app, event, row)) {
        event.preventDefault();
        return;
    }
    const target = getRowKeyTarget(row, event.key);
    if (!target) { return; }
    event.preventDefault();
    if (target instanceof HTMLInputElement) {
        focusSearchField(target);
    } else {
        target.focus();
    }
}

/**
 * Shift+arrow: extend the selection to the neighbouring row and focus it
 * @param app - The app's handlers
 * @param event - Keydown event
 * @param row - The focused trade row
 */
function extendSelectionByKey(app: App, event: KeyboardEvent, row: HTMLElement): void {
    const next = event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
    if (next instanceof HTMLElement && next.classList.contains(CSS_CLASSES.TRADE_ROW)) {
        app.renderer.selectRow(next, 'range', row);
        next.focus();
    }
}

/**
 * Selection shortcuts on a focused trade row
 * @param app - The app's handlers
 * @param event - Keydown event
 * @param row - The focused trade row
 * @returns True if the key was a selection shortcut and has been handled
 */
function handleRowSelectionKey(app: App, event: KeyboardEvent, row: HTMLElement): boolean {
    const withCommandKey = event.ctrlKey || event.metaKey;
    if (withCommandKey && event.key === ' ') {
        app.renderer.selectRow(row, 'toggle');
        return true;
    }
    if (withCommandKey && event.key.toLowerCase() === 'a') {
        app.renderer.selectAll();
        return true;
    }
    if (event.key === 'Escape') { return app.renderer.clearSelection(); }
    if (event.shiftKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        extendSelectionByKey(app, event, row);
        return true;
    }
    return false;
}

/**
 * Where focus should move when a navigation key is pressed on a trade row
 * @param row - The focused trade row
 * @param key - Pressed key
 * @returns The adjacent row, the Buying search field (Esc, or ↑ on the top row), or undefined
 */
function getRowKeyTarget(row: HTMLElement, key: string): HTMLElement | undefined {
    const searchInput = getElement<HTMLInputElement>(SEARCH_WANT_ID);
    const isRow = (element: Element | null): element is HTMLElement =>
        element instanceof HTMLElement && element.classList.contains(CSS_CLASSES.TRADE_ROW);

    if (key === 'Escape') { return searchInput; }
    if (key === 'ArrowDown') { return isRow(row.nextElementSibling) ? row.nextElementSibling : undefined; }
    if (key === 'ArrowUp') { return isRow(row.previousElementSibling) ? row.previousElementSibling : searchInput; }
    return undefined;
}
