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

import { QUICK_SEARCH } from '../constants/thresholds.js';
import { createMenuAccept, type FieldText } from './menu-accept.js';
import { createMenuKeyHandler } from './menu-keys.js';
import {
    type FieldMenu,
    getSubmenuQuery,
    getTypedSuggestions,
    keepHighlight,
    type Mode,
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

/** The rows each mode of a field's list shows */
interface MenuEntries {
    /** Text typed since the submenu opened */
    readonly submenuQuery: () => string;
    /** A submenu's rows under its Back row, filtered by what was typed in it */
    readonly submenu: (submenu: Submenu) => readonly Suggestion[];
    /** Item names and menu rows for typed text */
    readonly typed: (value: string) => readonly Suggestion[];
    /** The rows of a mode with the field's text now; undefined while closed */
    readonly forMode: (mode: Mode) => readonly Suggestion[] | undefined;
}

/**
 * Create what the list of a field shows in each mode
 * @param input - Search field
 * @param getNames - Unique item names to suggest from
 * @param menu - Lenses, shops and filters of this field
 * @param text - The field's text as the menu tracks it
 * @returns The rows per mode
 */
function createMenuEntries(input: HTMLInputElement, getNames: () => readonly string[], menu: FieldMenu, text: FieldText): MenuEntries {
    const submenuQuery = (): string => getSubmenuQuery(input.value, text.base);
    const submenu = (open: Submenu): readonly Suggestion[] => [{ kind: 'back', label: open.title }, ...open.getEntries(submenuQuery())];
    const typed = (value: string): readonly Suggestion[] => getTypedSuggestions(value, getNames(), menu.getActions(value));
    const forMode = (mode: Mode): readonly Suggestion[] | undefined => {
        switch (mode.kind) {
            case 'root': {
                return menu.getRootMenu();
            }
            case 'submenu': {
                return submenu(mode.submenu);
            }
            case 'typing': {
                return typed(input.value);
            }
            case 'closed': {
                return undefined;
            }
        }
    };
    return { submenuQuery, submenu, typed, forMode };
}

/**
 * A submenu of the field's menu
 * @param menu - Lenses, shops and filters of this field
 * @param submenuId - The submenu's ID
 * @returns The submenu, or undefined when the menu has none by that ID
 */
function findSubmenu(menu: FieldMenu, submenuId: string): Submenu | undefined {
    const entry = menu.getRootMenu().find(candidate => candidate.kind === 'submenu' && candidate.submenu.id === submenuId);
    return entry?.kind === 'submenu' ? entry.submenu : undefined;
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
    const entries = createMenuEntries(input, getNames, menu, text);

    function openRoot(): void {
        view.open(openRoot, { kind: 'root' }, () => menu.getRootMenu());
    }

    function openSubmenu(submenu: Submenu, highlight: number): void {
        view.open(() => { openSubmenu(submenu, highlight); }, { kind: 'submenu', submenu }, () => entries.submenu(submenu), highlight);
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
        view.open(update, { kind: 'typing' }, () => entries.typed(value));
    }

    /** Redraw an open list (counts or rows changed), keeping the highlight on the same row */
    function refresh(): void {
        const { mode } = state;
        const shown = entries.forMode(mode);
        if (shown) { view.show(mode, shown, keepHighlight(state.suggestions, state.highlighted, shown)); }
    }

    const picks = createMenuAccept({ input, menu, view, text, refresh, openRoot, openSubmenu });

    function openMenu(submenuId?: string): void {
        input.focus();
        const submenu = submenuId === undefined ? undefined : findSubmenu(menu, submenuId);
        if (submenu) {
            text.base = input.value;
            openSubmenu(submenu, 1);
            return;
        }
        openRoot();
    }

    const handleMenuKeys = createMenuKeyHandler({ input, menu, view, refresh, openRoot, ...picks, getSubmenuQuery: entries.submenuQuery });

    function handleKeydown(event: KeyboardEvent): boolean {
        // A key that acts on the list acts on the one for the text typed now
        typing.flush();
        // Escape also drops an opening still waiting for the list's code
        if (event.key === 'Escape') { view.cancelPendingOpen(); }
        return handleMenuKeys(event);
    }

    // Typing redraws the list once the typing rests: building it counts every category with a search
    // of its own, which would hold back the results of each key (they follow every key)
    const typing = createWhenResting(() => {
        // The field lost the focus, and with it the list, before the redraw came: it stays closed
        if (document.activeElement !== input && state.mode.kind === 'closed') { return; }
        update();
    });
    input.addEventListener('input', () => { typing.schedule(); });
    // A click means browsing: show the menu (typing switches to suggestions)
    input.addEventListener('click', () => {
        typing.flush();
        if (state.mode.kind === 'closed') { openRoot(); }
    });

    const closeNow = (): void => {
        typing.cancel();
        close();
    };
    return { close: closeNow, handleKeydown, openMenu, refresh, update };
}

/** Work run once the typing rests, however often it is asked for before */
interface WhenResting {
    readonly schedule: () => void;
    /** Run it now if it waits */
    readonly flush: () => void;
    /** Drop it if it waits */
    readonly cancel: () => void;
}

/**
 * Run work once no new request came for a moment (`QUICK_SEARCH.MENU_REST_MS`),
 * however often it is asked for before
 * @param work - The work
 * @returns Its scheduler
 */
function createWhenResting(work: () => void): WhenResting {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = (): void => {
        clearTimeout(timer);
        timer = undefined;
    };
    return {
        schedule: () => {
            cancel();
            timer = setTimeout(() => {
                timer = undefined;
                work();
            }, QUICK_SEARCH.MENU_REST_MS);
        },
        flush: () => {
            if (timer === undefined) { return; }
            cancel();
            work();
        },
        cancel,
    };
}
