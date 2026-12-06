/**
 * Keyboard handling of a search field menu (see autocomplete.ts).
 *
 * While the list is open: ↓/↑ move the highlight (↓ goes to the results when
 * there is no item name to complete), Enter accepts it (→ also opens a
 * submenu), Tab accepts a suggestion and continues to the next field. Esc
 * closes a menu opened by a click and keeps the search; while typing it closes
 * the list and lets the field clear itself. Without a list the keys behave
 * as usual; a fresh Backspace in an empty field removes the field's last pill.
 * In a submenu, Backspace or ← with nothing typed goes back. Delete on a
 * recent search forgets it.
 *
 * @module quick-search/menu-keys
 */

import type { FieldMenu, Mode, Suggestion } from './menu-model.js';

/** State and actions of the menu the keys work on */
export interface MenuKeyContext {
    readonly input: HTMLInputElement;
    readonly menu: FieldMenu;
    readonly getMode: () => Mode;
    readonly getSuggestions: () => readonly Suggestion[];
    readonly getHighlighted: () => number;
    readonly moveHighlight: (step: 1 | -1) => void;
    /** Text typed since the submenu opened */
    readonly getSubmenuQuery: () => string;
    readonly accept: (suggestion: Suggestion) => void;
    readonly close: () => void;
    /** Leave a submenu for the menu */
    readonly goBack: () => void;
    readonly openRoot: () => void;
    readonly refresh: () => void;
}

/**
 * Create the keydown handler of a field menu
 * @param context - The menu's state and actions
 * @returns Handler that returns true if the event was fully handled
 */
export function createMenuKeyHandler(context: MenuKeyContext): (event: KeyboardEvent) => boolean {
    const { input, menu, getMode, getSuggestions, getHighlighted, moveHighlight, getSubmenuQuery, accept, close, goBack, openRoot, refresh } = context;

    function highlightedRow(): Suggestion | undefined {
        return getSuggestions()[getHighlighted()];
    }

    function handleBackspace(event: KeyboardEvent): boolean {
        const inSubmenu = getMode().kind === 'submenu';
        if (inSubmenu && getSubmenuQuery() === '') {
            event.preventDefault();
            goBack();
            return true;
        }
        // A held key (auto-repeat after clearing the text) must not remove every pill
        if (input.value || event.repeat) { return false; }
        if (inSubmenu) {
            event.preventDefault();
            goBack();
            return true;
        }
        if (menu.removeLast?.()) {
            event.preventDefault();
            refresh();
            return true;
        }
        return false;
    }

    /**
     * → on a submenu row opens it
     * @param event - Keydown in the field
     * @returns True if a submenu was opened
     */
    function enterSubmenu(event: KeyboardEvent): boolean {
        const current = highlightedRow();
        if (current?.kind !== 'submenu') { return false; }
        event.preventDefault();
        accept(current);
        return true;
    }

    /**
     * ← in a submenu with nothing typed in it goes back
     * @param event - Keydown in the field
     * @returns True if the menu went back
     */
    function leaveSubmenu(event: KeyboardEvent): boolean {
        if (getMode().kind !== 'submenu' || getSubmenuQuery()) { return false; }
        event.preventDefault();
        goBack();
        return true;
    }

    /**
     * Enter finishes with the list: it picks the highlighted row, if any, and
     * closes the list, also after a pick that a click makes in place (a
     * category or filter: a click keeps the menu for the next pick). Rows that
     * navigate (a submenu, back) keep it open.
     * @param event - Keydown in the field
     * @returns True if Enter was used for a row; without one the field may still use it
     */
    function acceptHighlighted(event: KeyboardEvent): boolean {
        const current = highlightedRow();
        if (current === undefined) {
            close();
            return false;
        }
        event.preventDefault();
        accept(current);
        if (current.kind === 'action' || current.kind === 'toggle') { close(); }
        return true;
    }

    /**
     * Tab accepts a highlighted suggestion (not a menu row) and lets focus move on
     * @param event - Keydown in the field
     */
    function acceptOnTab(event: KeyboardEvent): void {
        const current = highlightedRow();
        if (current !== undefined && !event.shiftKey && (current.kind === 'name' || current.kind === 'action')) { accept(current); }
        close();
    }

    /**
     * ↓/↑ move the highlight; with no item name to complete, ↓ from the field
     * still goes into the results (the menu under typed text closes)
     * @param event - Keydown in the field
     * @returns True if the highlight moved
     */
    function moveOrLeave(event: KeyboardEvent): boolean {
        const down = event.key === 'ArrowDown';
        const hasNames = getSuggestions().some(suggestion => suggestion.kind === 'name');
        if (down && getHighlighted() === -1 && getMode().kind === 'typing' && !hasNames) {
            close();
            return false;
        }
        event.preventDefault();
        moveHighlight(down ? 1 : -1);
        return true;
    }

    /**
     * Esc goes back one step: out of a submenu to the menu, then it closes
     * the menu or the suggestions and keeps the search; the next Esc clears the field
     * @param event - Keydown in the field
     * @returns True if the field should not handle Esc itself
     */
    function closeOnEscape(event: KeyboardEvent): boolean {
        const kind = getMode().kind;
        if (kind === 'submenu') {
            event.preventDefault();
            goBack();
            return true;
        }
        close();
        const wasOpen = kind !== 'closed';
        if (wasOpen) { event.preventDefault(); }
        return wasOpen;
    }

    /**
     * Delete on a recent search forgets it (the list redraws from the store,
     * keeping the highlight in place); elsewhere it edits the text as usual
     * @param event - Keydown in the field
     * @returns True if a recent search was forgotten
     */
    function forgetHighlighted(event: KeyboardEvent): boolean {
        const current = highlightedRow();
        if (current?.kind !== 'recent') { return false; }
        event.preventDefault();
        current.forget();
        return true;
    }

    function handleListKey(event: KeyboardEvent): boolean {
        switch (event.key) {
            case 'ArrowDown':
            case 'ArrowUp': {
                return moveOrLeave(event);
            }
            case 'ArrowRight': {
                return enterSubmenu(event);
            }
            case 'ArrowLeft': {
                return leaveSubmenu(event);
            }
            case 'Enter': {
                return acceptHighlighted(event);
            }
            case 'Tab': {
                acceptOnTab(event);
                return false;
            }
            case 'Escape': {
                return closeOnEscape(event);
            }
            case 'Delete': {
                return forgetHighlighted(event);
            }
            default: {
                return false;
            }
        }
    }

    return (event: KeyboardEvent): boolean => {
        if (event.isComposing) { return false; }
        if (event.key === 'ArrowDown' && event.altKey) {
            event.preventDefault();
            if (getMode().kind === 'closed') { openRoot(); }
            return true;
        }
        if (event.key === 'Backspace') { return handleBackspace(event); }
        if (getSuggestions().length === 0) { return false; }
        return handleListKey(event);
    };
}
