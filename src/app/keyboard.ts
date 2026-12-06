/**
 * Global keyboard shortcuts: / and Ctrl+F focus the search, Ctrl+Shift+X
 * swaps the search fields, Alt+1…4 toggle the trade filters, ? opens the help.
 *
 * @module app/keyboard
 */

import { TRADE_FILTERS } from '../search/scope.js';
import { searchScopeStore } from '../stores/index.js';
import type { QuickFilters } from '../types.js';
import { focusSearchField, getElement, SEARCH_WANT_ID } from './dom.js';
import { openHelpDialog } from './help-setup.js';
import { swapSearchFields } from './search-setup.js';

/**
 * Whether a keystroke target is a text-entry control (where "/" must be typed)
 * @param target - Event target
 * @returns True for inputs, textareas, selects and contenteditable elements
 */
function isTextEntryTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLInputElement
        || target instanceof HTMLTextAreaElement
        || target instanceof HTMLSelectElement
        || (target instanceof HTMLElement && target.isContentEditable);
}

/**
 * A one-key shortcut that works from anywhere outside text fields and
 * dialogs: "/" focuses the search, "?" opens the help. Shift is allowed:
 * most layouts need it to type "?".
 * @param event - Keydown event
 * @param key - The key, e.g. "/"
 * @returns True if the event is that shortcut
 */
function isPageShortcut(event: KeyboardEvent, key: string): boolean {
    const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
    return event.key === key && !hasModifier
        && !isTextEntryTarget(event.target) && !document.querySelector('dialog[open]');
}

/**
 * Alt+1…4 toggle the trade filters, in menu order.
 * @param event - Keydown event
 * @param toggle - Flip a filter
 * @returns True if the event was a filter shortcut
 */
function handleFilterShortcut(event: KeyboardEvent, toggle: (key: keyof QuickFilters) => void): boolean {
    if (!event.altKey || event.ctrlKey || event.metaKey) { return false; }
    const digit = /^Digit(?<n>\d)$/.exec(event.code)?.groups?.['n'];
    const spec = digit ? TRADE_FILTERS[Number(digit) - 1] : undefined;
    if (!spec) { return false; }
    toggle(spec.key);
    return true;
}

/** Register global keyboard shortcuts (/ and Ctrl+F search focus, Ctrl+Shift+X swap, Alt+1…4 trade filters, ? help) */
export function setupKeyboardShortcuts(): void {
    document.addEventListener('keydown', event => {
        if (!document.querySelector('dialog[open]') && handleFilterShortcut(event, key => { searchScopeStore.toggleFilter(key); })) {
            event.preventDefault();
            return;
        }
        if (isPageShortcut(event, '?')) {
            event.preventDefault();
            openHelpDialog();
            return;
        }
        const searchInput = getElement<HTMLInputElement>(SEARCH_WANT_ID);
        const withCommandKey = event.ctrlKey || event.metaKey;

        // "/" or Ctrl+F / Cmd+F focus the search; a second Ctrl+F falls through to the browser's find
        const isCtrlF = withCommandKey && event.key === 'f' && document.activeElement !== searchInput;
        if (isPageShortcut(event, '/') || isCtrlF) {
            event.preventDefault();
            focusSearchField(searchInput);
        } else if (withCommandKey && event.shiftKey && event.key === 'X') {
            // Ctrl+Shift+X / Cmd+Shift+X: Swap search fields
            event.preventDefault();
            swapSearchFields();
        }
    });
}
