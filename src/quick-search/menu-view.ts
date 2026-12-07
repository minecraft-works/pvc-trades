/**
 * The open list of a search field menu (see autocomplete.ts): what it shows
 * and highlights, opening and closing it, and browsing it by touch.
 *
 * The rows are rendered by menu-list.ts, its own chunk (ADR-021): it starts
 * loading as the field is set up, and until it is in the list stays closed.
 * On a touch screen the first touch in the open list hides the keyboard (the
 * field lets go of focus) and the list stays open until it closes or the
 * field is used again.
 *
 * @module quick-search/menu-view
 */

import { toastLoadFailure } from '../rendering/toast.js';
import { hideBackdrop, showBackdrop } from './menu-backdrop.js';
import type * as MenuList from './menu-list.js';
import { createListbox, createRenderer, fitAboveKeyboard, loadMenuList } from './menu-listbox.js';
import {
    CLOSED,
    type FieldMenu,
    getListLayout,
    type Mode,
    resolveHighlight,
    type Selectable,
    stepHighlight,
    type Suggestion,
} from './menu-model.js';

/** What the list shows */
export interface MenuState {
    mode: Mode;
    suggestions: readonly Suggestion[];
    /** Index of the highlighted suggestion, -1 for none */
    highlighted: number;
}

/** The list of one search field */
export interface MenuView {
    /** What the list shows; read it, or set the mode just before reopening */
    readonly state: MenuState;
    /**
     * Open (or redraw) the list once its code is in
     * @param replay - The opening to run once the code is in, if it is not yet
     * @param next - Mode to show
     * @param getEntries - Rows to show, read after the menu settled for opening
     * @param highlight - Row to highlight, -1 for none
     */
    open: (replay: () => void, next: Mode, getEntries: () => readonly Suggestion[], highlight?: number) => void;
    /** Show rows (none closes the list), highlighting one (-1 for none) */
    show: (next: Mode, entries: readonly Suggestion[], highlight?: number) => void;
    close: () => void;
    moveHighlight: (step: 1 | -1) => void;
    /** Drop an opening still waiting for the list's code */
    cancelPendingOpen: () => void;
}

let instanceCount = 0;

/**
 * Create the list of a search field
 * @param input - Search field (its parent must be positioned)
 * @param menu - Lenses, shops and filters of this field
 * @param onPick - Accept a row picked by pointer
 * @returns The list
 */
export function createMenuView(input: HTMLInputElement, menu: FieldMenu, onPick: (suggestion: Selectable) => void): MenuView {
    instanceCount++;
    const list = createListbox(input);
    const state: MenuState = { mode: CLOSED, suggestions: [], highlighted: -1 };
    // Browsing the list by touch: the field let go of focus to hide a phone's
    // keyboard, and the list stays open without it until it closes or the field is used again
    let browsing = false;
    // The option element of each suggestion (undefined for headings), by suggestion index
    let optionElements: readonly (HTMLLIElement | undefined)[] = [];

    const idPrefix = `${list.id}-${instanceCount}`;
    let renderer: MenuList.MenuListRenderer | undefined;
    // An opening that waits for the list's code, and whether that load is under way
    let pendingOpen: (() => void) | undefined;
    let waitingForList = false;
    // Not needed for the first render, but ready long before the first list
    loadMenuList().catch(() => { /* tried again when a list opens */ });

    function pick(suggestion: Selectable, index: number): void {
        state.highlighted = index;
        onPick(suggestion);
        // A pick by pointer leaves no keyboard highlight behind: on the
        // menu (or the submenu it opened) it would look like a second kind of "selected"
        if (state.mode.kind !== 'closed') {
            state.highlighted = -1;
            renderHighlight();
        }
    }

    /**
     * The list's renderer, once its code has loaded
     * @returns The renderer, or undefined until then
     */
    function getRenderer(): MenuList.MenuListRenderer | undefined {
        renderer ??= createRenderer(list, idPrefix, pick);
        return renderer;
    }

    /**
     * Whether the list can open now. Until its code is in the list stays
     * closed, so the keys act as for a closed list; the latest opening asked
     * for runs once the code is in, if the field still has the focus and
     * nothing closed the list meanwhile. A failed load is told in a toast and
     * tried again at the next opening.
     * @param replay - The opening to run later
     * @returns True to open now
     */
    function canOpen(replay: () => void): boolean {
        if (getRenderer()) { return true; }
        pendingOpen = replay;
        if (waitingForList) { return false; }
        waitingForList = true;
        loadMenuList().then(() => {
            waitingForList = false;
            const next = pendingOpen;
            pendingOpen = undefined;
            if (next && document.activeElement === input) { next(); }
        }).catch((error: unknown) => {
            waitingForList = false;
            pendingOpen = undefined;
            toastLoadFailure('the search menu')(error);
        });
        return false;
    }

    function renderHighlight(): void {
        for (const [index, option] of optionElements.entries()) {
            option?.setAttribute('aria-selected', String(index === state.highlighted));
        }
        const active = optionElements[state.highlighted];
        if (active) {
            input.setAttribute('aria-activedescendant', active.id);
            active.scrollIntoView({ block: 'nearest' });
        } else {
            input.removeAttribute('aria-activedescendant');
        }
    }

    function renderList(): void {
        const rows = getRenderer();
        if (!rows) { return; }
        const { suggestions } = state;
        optionElements = rows.render(suggestions);
        const isOpen = suggestions.length > 0;
        const { isMenu, isGrid } = getListLayout(state.mode, suggestions, menu.rootLayout);
        list.classList.toggle('hidden', !isOpen);
        list.classList.toggle('search-suggestions--menu', isMenu);
        list.classList.toggle('search-suggestions--grid', isGrid);
        list.setAttribute('aria-label', isMenu ? 'Search options' : 'Item suggestions');
        input.setAttribute('aria-expanded', String(isOpen));
        if (isOpen) {
            showBackdrop(dismiss);
            fitAboveKeyboard(list);
        } else {
            hideBackdrop(dismiss);
        }
        renderHighlight();
    }

    /** Close the list and leave the field (also hides a phone's keyboard) */
    function dismiss(): void {
        close();
        input.blur();
    }

    function show(next: Mode, entries: readonly Suggestion[], highlight = -1): void {
        state.mode = entries.length > 0 ? next : CLOSED;
        state.suggestions = entries;
        state.highlighted = resolveHighlight(entries, highlight);
        renderList();
    }

    function close(): void {
        browsing = false;
        pendingOpen = undefined;
        show(CLOSED, []);
    }

    function open(replay: () => void, next: Mode, getEntries: () => readonly Suggestion[], highlight = -1): void {
        if (!canOpen(replay)) { return; }
        // About to open (not redraw): the menu may settle what it shows while open
        if (state.mode.kind === 'closed') { menu.onOpen?.(); }
        show(next, getEntries(), highlight);
    }

    function moveHighlight(step: 1 | -1): void {
        state.highlighted = stepHighlight(state.suggestions, state.highlighted, step);
        renderHighlight();
    }

    input.addEventListener('blur', () => {
        if (!browsing) { close(); }
    });
    input.addEventListener('focus', () => { browsing = false; });
    // The first touch in an open list (a tap or a scroll) makes room for it: the field
    // lets go of focus, which hides a phone's keyboard, and the list grows to fit
    list.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'touch' || state.mode.kind === 'closed' || document.activeElement !== input) { return; }
        browsing = true;
        input.blur();
    });

    return { state, open, show, close, moveHighlight, cancelPendingOpen: () => { pendingOpen = undefined; } };
}
