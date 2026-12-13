/**
 * Search field menu (WAI-ARIA combobox pattern): item-name autocomplete plus
 * the field's lenses, shops and filters (see ADR-023).
 *
 * - Clicking the field, or Alt+↓, opens its menu: the field's categories,
 *   then (Buying) Shops & owners › and the filters. Categories and filters
 *   are picked in place and keep the menu open. Recent searches, if any,
 *   come first (recent-menu.ts): picking one restores it, Delete forgets it.
 * - Typing keeps the menu, below up to five matching item names; picks made
 *   there keep the typed text (except a shop found by its name).
 * - On a touch screen the first touch in the open list hides the keyboard
 *   (the field lets go of focus) and the list stays open, so browsing gets
 *   the whole screen; tapping the field again brings the keyboard back.
 *   A bar at the bottom closes the menu, and so does Back (url-sync.ts), which
 *   keeps what was picked (see menu-backdrop.ts).
 * - In a submenu, typing narrows its list (text already in the field is kept
 *   and put back on leaving); Backspace or ← with nothing typed goes back.
 *
 * This module decides what the list shows as the field is used. It is its
 * own chunk (ADR-021): the search fields reach it through
 * lazy-autocomplete.ts, which keeps the keys of a closed menu and the
 * latest opening until it is in. The open
 * list (state, highlight, touch browsing) is menu-view.ts, what a pick does
 * menu-accept.ts, the keys menu-keys.ts, the listbox element menu-listbox.ts,
 * the rows are rendered by menu-list.ts (its own chunk, ADR-021: nothing is
 * listed in the first render; it starts loading as the field is set up, and
 * until it is in the list stays closed) and the pure rules (typed
 * suggestions, highlight) live in menu-model.ts.
 *
 * @module quick-search/autocomplete
 */

import { createMenuAccept, type FieldText } from './menu-accept.js';
import { createMenuKeyHandler } from './menu-keys.js';
import {
    type FieldMenu,
    getSubmenuQuery,
    getTypedSuggestions,
    keepHighlight,
    NO_MENU,
    type Submenu,
    type Suggestion,
} from './menu-model.js';
import { createMenuView } from './menu-view.js';

/** Public API */
export interface Autocomplete {
    /**
     * Handle a keydown in the field. Returns true if the event was fully
     * handled (the caller should stop), false to let normal handling continue.
     */
    handleKeydown: (event: KeyboardEvent) => boolean;
    /** Close the list */
    close: () => void;
    /** Focus the field and open its menu, or one of its submenus by ID */
    openMenu: (submenuId?: string) => void;
    /** Re-render an open list, e.g. after the scope changed elsewhere */
    refresh: () => void;
    /** Show what the field's text calls for, as typing in it does */
    update: () => void;
}

/**
 * Attach the menu to a search field.
 * @param input - Search field (its parent must be positioned)
 * @param getNames - Unique item names to suggest from
 * @param menu - Lenses, shops and filters of this field
 * @returns Autocomplete handler
 */
export function createAutocomplete(
    input: HTMLInputElement,
    getNames: () => readonly string[],
    menu: FieldMenu = NO_MENU
): Autocomplete {
    const view = createMenuView(input, menu, (suggestion) => { picks.accept(suggestion); });
    const { state, close } = view;
    const text: FieldText = { accepted: undefined, base: '' };

    function openRoot(): void {
        view.open(openRoot, { kind: 'root' }, () => menu.getRootMenu());
    }

    function submenuQuery(): string {
        return getSubmenuQuery(input.value, text.base);
    }

    function submenuEntries(submenu: Submenu): readonly Suggestion[] {
        return [{ kind: 'back', label: submenu.title }, ...submenu.getEntries(submenuQuery())];
    }

    function typedEntries(value: string): readonly Suggestion[] {
        return getTypedSuggestions(value, getNames(), menu.getActions(value));
    }

    function openSubmenu(submenu: Submenu, highlight: number): void {
        view.open(() => { openSubmenu(submenu, highlight); }, { kind: 'submenu', submenu }, () => submenuEntries(submenu), highlight);
    }

    function update(): void {
        const value = input.value;
        if (state.mode.kind === 'submenu') {
            openSubmenu(state.mode.submenu, -1);
            return;
        }
        if (value === text.accepted) {
            close();
            return;
        }
        text.accepted = undefined;
        if (!value.trim()) {
            // Clearing the text while a list is open brings back the menu
            if (state.mode.kind === 'closed') { close(); } else { openRoot(); }
            return;
        }
        // Replayed from the text in the field once the list's code is in
        view.open(update, { kind: 'typing' }, () => typedEntries(value));
    }

    /** Redraw an open list (counts or rows changed), keeping the highlight on the same row */
    function refresh(): void {
        const { mode } = state;
        let entries: readonly Suggestion[];
        switch (mode.kind) {
            case 'root': {
                entries = menu.getRootMenu();
                break;
            }
            case 'submenu': {
                entries = submenuEntries(mode.submenu);
                break;
            }
            case 'typing': {
                entries = typedEntries(input.value);
                break;
            }
            case 'closed': {
                return;
            }
        }
        view.show(mode, entries, keepHighlight(state.suggestions, state.highlighted, entries));
    }

    const picks = createMenuAccept({ input, menu, view, text, refresh, openRoot, openSubmenu });

    function openMenu(submenuId?: string): void {
        input.focus();
        const entry = submenuId === undefined
            ? undefined
            : menu.getRootMenu().find(candidate => candidate.kind === 'submenu' && candidate.submenu.id === submenuId);
        if (entry?.kind === 'submenu') {
            text.base = input.value;
            openSubmenu(entry.submenu, 1);
            return;
        }
        openRoot();
    }

    const handleMenuKeys = createMenuKeyHandler({
        input,
        menu,
        view,
        refresh,
        openRoot,
        ...picks,
        getSubmenuQuery: submenuQuery,
    });

    function handleKeydown(event: KeyboardEvent): boolean {
        // Escape also drops an opening still waiting for the list's code
        if (event.key === 'Escape') { view.cancelPendingOpen(); }
        return handleMenuKeys(event);
    }

    input.addEventListener('input', update);
    // A click means browsing: show the menu (typing switches to suggestions)
    input.addEventListener('click', () => {
        if (state.mode.kind === 'closed') { openRoot(); }
    });

    return { handleKeydown, close, openMenu, refresh, update };
}
