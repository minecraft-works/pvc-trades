/**
 * Keyboard handling of a search field menu (see autocomplete.ts).
 *
 * While the list is open: ↓/↑ move the highlight (↓ goes to the results when
 * there is no item name to complete), Enter accepts it (→ also opens a
 * submenu), Tab accepts a suggestion and continues to the next field. Esc
 * closes a menu opened by a click and keeps the search; while typing it closes
 * the list and lets the field clear itself. Without a list the keys behave
 * as usual; a fresh Backspace in an empty field removes the field's last pill.
 * In a submenu, Backspace or ← with nothing typed goes back.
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
    const { input, menu } = context;

    function highlightedRow(): Suggestion | undefined {
        return context.getSuggestions()[context.getHighlighted()];
    }

    function handleBackspace(event: KeyboardEvent): boolean {
        const inSubmenu = context.getMode().kind === 'submenu';
        if (inSubmenu && context.getSubmenuQuery() === '') {
            event.preventDefault();
            context.goBack();
            return true;
        }
        // A held key (auto-repeat after clearing the text) must not remove every pill
        if (input.value || event.repeat) { return false; }
        if (inSubmenu) {
            event.preventDefault();
            context.goBack();
            return true;
        }
        if (menu.removeLast?.()) {
            event.preventDefault();
            context.refresh();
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
        context.accept(current);
        return true;
    }

    /**
     * ← in a submenu with nothing typed in it goes back
     * @param event - Keydown in the field
     * @returns True if the menu went back
     */
    function leaveSubmenu(event: KeyboardEvent): boolean {
        if (context.getMode().kind !== 'submenu' || context.getSubmenuQuery()) { return false; }
        event.preventDefault();
        context.goBack();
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
            context.close();
            return false;
        }
        event.preventDefault();
        context.accept(current);
        if (current.kind === 'action' || current.kind === 'toggle') { context.close(); }
        return true;
    }

    /**
     * Tab accepts a highlighted suggestion (not a menu row) and lets focus move on
     * @param event - Keydown in the field
     */
    function acceptOnTab(event: KeyboardEvent): void {
        const current = highlightedRow();
        if (current !== undefined && !event.shiftKey && (current.kind === 'name' || current.kind === 'action')) { context.accept(current); }
        context.close();
    }

    /**
     * ↓/↑ move the highlight; with no item name to complete, ↓ from the field
     * still goes into the results (the menu under typed text closes)
     * @param event - Keydown in the field
     * @returns True if the highlight moved
     */
    function moveOrLeave(event: KeyboardEvent): boolean {
        const down = event.key === 'ArrowDown';
        const hasNames = context.getSuggestions().some(suggestion => suggestion.kind === 'name');
        if (down && context.getHighlighted() === -1 && context.getMode().kind === 'typing' && !hasNames) {
            context.close();
            return false;
        }
        event.preventDefault();
        context.moveHighlight(down ? 1 : -1);
        return true;
    }

    /**
     * Esc closes a menu opened by a click but keeps the search; while typing it also lets the field clear
     * @param event - Keydown in the field
     * @returns True if the field should not handle Esc itself
     */
    function closeOnEscape(event: KeyboardEvent): boolean {
        const kind = context.getMode().kind;
        const isMenu = kind === 'root' || kind === 'submenu';
        context.close();
        if (isMenu) { event.preventDefault(); }
        return isMenu;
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
            default: {
                return false;
            }
        }
    }

    return (event: KeyboardEvent): boolean => {
        if (event.isComposing) { return false; }
        if (event.key === 'ArrowDown' && event.altKey) {
            event.preventDefault();
            if (context.getMode().kind === 'closed') { context.openRoot(); }
            return true;
        }
        if (event.key === 'Backspace') { return handleBackspace(event); }
        if (context.getSuggestions().length === 0) { return false; }
        return handleListKey(event);
    };
}
