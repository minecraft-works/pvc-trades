/**
 * What picking a row of a search field menu does (see autocomplete.ts): an
 * item name fills the field, a category or filter is picked in place and
 * keeps the menu open, a submenu opens (Back leaves it and puts back the text
 * it was opened on), and anything else closes the menu.
 *
 * @module quick-search/menu-accept
 */

import type { ActionSuggestion, FieldMenu, Submenu, Suggestion } from './menu-model.js';
import type { MenuView } from './menu-view.js';

/** The field's text as the menu tracks it, shared with autocomplete.ts */
export interface FieldText {
    /** Value a pick put in the field: its input event closes the list instead of suggesting */
    accepted: string | undefined;
    /**
     * Text in the field when a submenu opened: only what is typed after it
     * filters the submenu, and it is put back when the submenu is left
     */
    base: string;
}

/** What a pick works on */
export interface MenuAcceptDeps {
    readonly input: HTMLInputElement;
    readonly menu: FieldMenu;
    readonly view: MenuView;
    readonly text: FieldText;
    /** Redraw the open list, keeping the highlight on the same row */
    readonly refresh: () => void;
    readonly openRoot: () => void;
    readonly openSubmenu: (submenu: Submenu, highlight: number) => void;
}

/** Picking rows of a field menu */
export interface MenuAccept {
    accept: (suggestion: Suggestion) => void;
    /** Leave a submenu for the menu */
    goBack: () => void;
}

function dispatchInput(input: HTMLInputElement): void {
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Leave a submenu for the menu
 * @param deps - The field, its menu and list
 */
function goBack(deps: MenuAcceptDeps): void {
    const { input, view: { state }, text, openRoot } = deps;
    state.mode = { kind: 'root' };
    if (input.value !== text.base) {
        // Put back the search the submenu filter was typed after
        input.value = text.base;
        text.accepted = undefined;
        dispatchInput(input);
    }
    openRoot();
}

/**
 * Pick an action row
 * @param deps - The field, its menu and list
 * @param action - The row's action
 */
function acceptAction(deps: MenuAcceptDeps, action: ActionSuggestion): void {
    const { input, menu, view: { state, close }, text, refresh } = deps;
    // Stays open: a row that is not available can only be read
    if (action.disabled) { return; }
    const { kind } = state.mode;
    if (action.keepOpen && kind !== 'submenu') {
        // Picked in place: the search text stays and narrows the counts
        action.accept();
        refresh();
        return;
    }
    if (kind === 'typing') {
        // A shop found by its name: the text was only looking for it, so the field is cleared
        text.accepted = '';
        input.value = '';
        close();
        action.accept();
        dispatchInput(input);
        menu.onCommit?.();
        return;
    }
    const restore = kind === 'submenu' && input.value !== text.base;
    if (restore) {
        input.value = text.base;
        text.accepted = text.base;
    }
    close();
    action.accept();
    if (restore) { dispatchInput(input); }
    menu.onCommit?.();
}

/**
 * Create what picking a row of a field menu does
 * @param deps - The field, its menu and list, and how to reopen them
 * @returns Accept and go back
 */
export function createMenuAccept(deps: MenuAcceptDeps): MenuAccept {
    const { input, menu, view: { close }, text, refresh, openSubmenu } = deps;

    function accept(suggestion: Suggestion): void {
        switch (suggestion.kind) {
            case 'name': {
                text.accepted = suggestion.name;
                input.value = suggestion.name;
                close();
                dispatchInput(input);
                menu.onCommit?.();
                return;
            }
            case 'recent': {
                close();
                suggestion.restore();
                menu.onCommit?.();
                return;
            }
            case 'action': {
                acceptAction(deps, suggestion.action);
                return;
            }
            case 'toggle': {
                // Ticked in place, keeping the search text, like a category
                suggestion.toggle();
                refresh();
                return;
            }
            case 'submenu': {
                text.base = input.value;
                openSubmenu(suggestion.submenu, 1);
                return;
            }
            case 'back': {
                goBack(deps);
                return;
            }
            case 'heading': {
                return;
            }
        }
    }

    return { accept, goBack: () => { goBack(deps); } };
}
