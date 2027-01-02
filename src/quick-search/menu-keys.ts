/**
 * Keyboard handling of a search field menu (see autocomplete.ts).
 *
 * While the list is open: ↓/↑ move the highlight (↓ goes to the results when
 * there is nothing typed to complete: no item name, no shop named), Enter accepts it (→ also opens a
 * submenu), Tab accepts a suggestion and continues to the next field. Esc
 * closes a menu opened by a click and keeps the search; while typing it closes
 * the list and lets the field clear itself. Without a list the keys behave
 * as usual; a fresh Backspace in an empty field removes the field's last pill.
 * In a submenu, Backspace or ← with nothing typed goes back. Delete on a
 * recent search forgets it.
 *
 * @module quick-search/menu-keys
 */

import type { FieldMenu, Suggestion } from './menu-model.js';
import type { MenuView } from './menu-view.js';

/** State and actions of the menu the keys work on */
export interface MenuKeyContext {
    readonly input: HTMLInputElement;
    readonly menu: FieldMenu;
    /** The open list: what it shows, its highlight, closing it */
    readonly view: MenuView;
    /** Text typed since the submenu opened */
    readonly getSubmenuQuery: () => string;
    readonly accept: (suggestion: Suggestion) => void;
    /** Leave a submenu for the menu */
    readonly goBack: () => void;
    readonly openRoot: () => void;
    readonly refresh: () => void;
}

/** A key's handler: true if the event was fully handled */
type KeyHandler = (context: MenuKeyContext, event: KeyboardEvent) => boolean;

function highlightedRow({ view: { state } }: MenuKeyContext): Suggestion | undefined {
    return state.suggestions[state.highlighted];
}

/**
 * Backspace with nothing typed goes back from a submenu, or removes the field's last pill
 * @param context - The menu's state and actions
 * @param event - Keydown in the field
 * @returns True if it went back or removed a pill
 */
function handleBackspace(context: MenuKeyContext, event: KeyboardEvent): boolean {
    const { input, menu, view: { state }, getSubmenuQuery, goBack, refresh } = context;
    const inSubmenu = state.mode.kind === 'submenu';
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
 * @param context - The menu's state and actions
 * @param event - Keydown in the field
 * @returns True if a submenu was opened
 */
function enterSubmenu(context: MenuKeyContext, event: KeyboardEvent): boolean {
    const current = highlightedRow(context);
    if (current?.kind !== 'submenu') { return false; }
    event.preventDefault();
    context.accept(current);
    return true;
}

/**
 * ← in a submenu with nothing typed in it goes back
 * @param context - The menu's state and actions
 * @param event - Keydown in the field
 * @returns True if the menu went back
 */
function leaveSubmenu(context: MenuKeyContext, event: KeyboardEvent): boolean {
    if (context.view.state.mode.kind !== 'submenu' || context.getSubmenuQuery()) { return false; }
    event.preventDefault();
    context.goBack();
    return true;
}

/**
 * Enter finishes with the list: it picks the highlighted row, if any, and
 * closes the list, also after a pick that a click makes in place (a
 * category or filter: a click keeps the menu for the next pick). Rows that
 * navigate (a submenu, back) keep it open.
 * @param context - The menu's state and actions
 * @param event - Keydown in the field
 * @returns True if Enter was used for a row; without one the field may still use it
 */
function acceptHighlighted(context: MenuKeyContext, event: KeyboardEvent): boolean {
    const current = highlightedRow(context);
    if (current === undefined) {
        context.view.close();
        return false;
    }
    event.preventDefault();
    context.accept(current);
    if (current.kind === 'action' || current.kind === 'toggle') { context.view.close(); }
    return true;
}

/**
 * Tab accepts a highlighted suggestion (not a menu row) and lets focus move on
 * @param context - The menu's state and actions
 * @param event - Keydown in the field
 * @returns False: the field still moves the focus
 */
function acceptOnTab(context: MenuKeyContext, event: KeyboardEvent): boolean {
    const current = highlightedRow(context);
    if (current !== undefined && !event.shiftKey && (current.kind === 'name' || current.kind === 'action')) { context.accept(current); }
    context.view.close();
    return false;
}

/**
 * ↓/↑ move the highlight; with nothing typed to complete (an item name, or
 * a shop the text names), ↓ from the field still goes into the results (the
 * menu under typed text closes)
 * @param context - The menu's state and actions
 * @param event - Keydown in the field
 * @returns True if the highlight moved
 */
function moveOrLeave(context: MenuKeyContext, event: KeyboardEvent): boolean {
    const { state, close, moveHighlight } = context.view;
    const down = event.key === 'ArrowDown';
    const completes = state.suggestions.some(suggestion => suggestion.kind === 'name' || (suggestion.kind === 'action' && suggestion.action.completes === true));
    if (down && state.highlighted === -1 && state.mode.kind === 'typing' && !completes) {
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
 * @param context - The menu's state and actions
 * @param event - Keydown in the field
 * @returns True if the field should not handle Esc itself
 */
function closeOnEscape(context: MenuKeyContext, event: KeyboardEvent): boolean {
    const kind = context.view.state.mode.kind;
    if (kind === 'submenu') {
        event.preventDefault();
        context.goBack();
        return true;
    }
    context.view.close();
    const wasOpen = kind !== 'closed';
    if (wasOpen) { event.preventDefault(); }
    return wasOpen;
}

/**
 * Delete on a recent search forgets it (the list redraws from the store,
 * keeping the highlight in place); elsewhere it edits the text as usual
 * @param context - The menu's state and actions
 * @param event - Keydown in the field
 * @returns True if a recent search was forgotten
 */
function forgetHighlighted(context: MenuKeyContext, event: KeyboardEvent): boolean {
    const current = highlightedRow(context);
    if (current?.kind !== 'recent') { return false; }
    event.preventDefault();
    current.forget();
    return true;
}

/** What each key does while the list is open */
const LIST_KEYS: ReadonlyMap<string, KeyHandler> = new Map([
    ['ArrowDown', moveOrLeave],
    ['ArrowUp', moveOrLeave],
    ['ArrowRight', enterSubmenu],
    ['ArrowLeft', leaveSubmenu],
    ['Enter', acceptHighlighted],
    ['Tab', acceptOnTab],
    ['Escape', closeOnEscape],
    ['Delete', forgetHighlighted],
]);

/**
 * Create the keydown handler of a field menu
 * @param context - The menu's state and actions
 * @returns Handler that returns true if the event was fully handled
 */
export function createMenuKeyHandler(context: MenuKeyContext): (event: KeyboardEvent) => boolean {
    const { view: { state }, openRoot } = context;
    return (event: KeyboardEvent): boolean => {
        if (event.isComposing) { return false; }
        if (event.key === 'ArrowDown' && event.altKey) {
            event.preventDefault();
            if (state.mode.kind === 'closed') { openRoot(); }
            return true;
        }
        if (event.key === 'Backspace') { return handleBackspace(context, event); }
        if (state.suggestions.length === 0) { return false; }
        return LIST_KEYS.get(event.key)?.(context, event) ?? false;
    };
}
