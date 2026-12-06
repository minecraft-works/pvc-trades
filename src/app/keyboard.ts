/**
 * Global keyboard shortcuts: / and Ctrl+F focus the search, Ctrl+Shift+X
 * swaps the search fields, Alt+1…4 toggle the trade filters, ? opens the help.
 *
 * @module app/keyboard
 */

import { handleFilterShortcut } from '../quick-search/scope-pills.js';
import { searchScopeStore } from '../stores/index.js';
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
 * "/" focuses the search from anywhere outside text fields and dialogs
 * @param event - Keydown event
 * @returns True if the event is the "/" shortcut
 */
function isSlashSearchShortcut(event: KeyboardEvent): boolean {
    const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
    return event.key === '/' && !hasModifier
        && !isTextEntryTarget(event.target) && !document.querySelector('dialog[open]');
}

/**
 * "?" opens the help from anywhere outside text fields and dialogs. Shift is
 * allowed: most layouts need it to type "?".
 * @param event - Keydown event
 * @returns True if the event is the "?" shortcut
 */
function isHelpShortcut(event: KeyboardEvent): boolean {
    const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
    return event.key === '?' && !hasModifier
        && !isTextEntryTarget(event.target) && !document.querySelector('dialog[open]');
}

/** Register global keyboard shortcuts (/ and Ctrl+F search focus, Ctrl+Shift+X swap, Alt+1…4 trade filters, ? help) */
export function setupKeyboardShortcuts(): void {
    document.addEventListener('keydown', event => {
        if (!document.querySelector('dialog[open]') && handleFilterShortcut(event, key => { searchScopeStore.toggleFilter(key); })) {
            event.preventDefault();
            return;
        }
        if (isHelpShortcut(event)) {
            event.preventDefault();
            openHelpDialog();
            return;
        }
        const searchInput = getElement<HTMLInputElement>(SEARCH_WANT_ID);
        const withCommandKey = event.ctrlKey || event.metaKey;

        // "/" or Ctrl+F / Cmd+F focus the search; a second Ctrl+F falls through to the browser's find
        const isCtrlF = withCommandKey && event.key === 'f' && document.activeElement !== searchInput;
        if (isSlashSearchShortcut(event) || isCtrlF) {
            event.preventDefault();
            focusSearchField(searchInput);
        } else if (withCommandKey && event.shiftKey && event.key === 'X') {
            // Ctrl+Shift+X / Cmd+Shift+X: Swap search fields
            event.preventDefault();
            swapSearchFields();
        }
    });
}
