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
 * The keys are handled in menu-keys.ts, the rows are rendered by
 * menu-list.ts (its own chunk, ADR-021: nothing is listed in the first
 * render; it starts loading as the field is set up, and until it is in the
 * list stays closed) and the pure rules (typed suggestions, highlight) live in
 * menu-model.ts.
 *
 * @module quick-search/autocomplete
 */

import { QUICK_SEARCH } from '../constants.js';
import { toastLoadFailure } from '../rendering/toast.js';
import { getDoneBarTop, hideBackdrop, showBackdrop } from './menu-backdrop.js';
import { createMenuKeyHandler } from './menu-keys.js';
import type * as MenuList from './menu-list.js';
import {
    type ActionSuggestion,
    CLOSED,
    type FieldMenu,
    getListLayout,
    getSubmenuQuery,
    getTypedSuggestions,
    keepHighlight,
    type Mode,
    NO_MENU,
    resolveHighlight,
    type Selectable,
    stepHighlight,
    type Submenu,
    type Suggestion,
} from './menu-model.js';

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
}

const ARIA_LABEL = 'aria-label';

let instanceCount = 0;

let menuList: typeof MenuList | undefined;
let menuListLoading: Promise<typeof MenuList> | undefined;

/**
 * Load the code that renders the lists (once); a failed load is tried again on the next call
 * @returns The module
 */
function loadMenuList(): Promise<typeof MenuList> {
    menuListLoading ??= import('./menu-list.js').then((module) => {
        menuList = module;
        return module;
    }).catch((error: unknown) => {
        menuListLoading = undefined;
        throw error;
    });
    return menuListLoading;
}

/**
 * Create the listbox under a field and make the field its combobox
 * @param input - Search field (its parent must be positioned)
 * @returns The list element
 */
function createListbox(input: HTMLInputElement): HTMLUListElement {
    const listId = `${input.id}-suggestions`;
    const list = document.createElement('ul');
    list.id = listId;
    list.className = 'search-suggestions hidden';
    list.setAttribute('role', 'listbox');
    list.setAttribute(ARIA_LABEL, 'Item suggestions');
    // Keep focus in the field when the list's scrollbar is dragged
    list.addEventListener('mousedown', (event) => { event.preventDefault(); });
    input.parentElement?.append(list);

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', listId);
    input.setAttribute('aria-expanded', 'false');
    // The browser's own saved-entry dropdown would stack on top of ours
    input.setAttribute('autocomplete', 'off');
    return list;
}

/**
 * Keep an open list above a phone's on-screen keyboard and the bar that
 * closes the menu. The keyboard only shrinks the visual viewport, which CSS
 * viewport units don't follow, so the room below the list's top goes to
 * its max-height (--menu-room).
 * @param list - The listbox element
 */
function fitAboveKeyboard(list: HTMLElement): void {
    if (list.classList.contains('hidden')) { return; }
    const viewport = globalThis.visualViewport;
    const visibleBottom = viewport ? viewport.offsetTop + viewport.height : globalThis.innerHeight;
    const room = Math.min(visibleBottom, getDoneBarTop() ?? visibleBottom) - list.getBoundingClientRect().top - QUICK_SEARCH.MENU_KEYBOARD_GAP_PX;
    list.style.setProperty('--menu-room', `${String(Math.round(Math.max(room, QUICK_SEARCH.MENU_MIN_HEIGHT_PX)))}px`);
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
    instanceCount++;
    const list = createListbox(input);

    let mode: Mode = CLOSED;
    let suggestions: readonly Suggestion[] = [];
    let highlighted = -1;
    let acceptedValue: string | undefined;
    // Text in the field when a submenu opened: only what is typed after it filters the submenu,
    // and it is put back when the submenu is left
    let submenuBase = '';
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
        highlighted = index;
        accept(suggestion);
        // A pick by pointer leaves no keyboard highlight behind: on the
        // menu (or the submenu it opened) it would look like a second kind of "selected"
        if (mode.kind !== 'closed') {
            highlighted = -1;
            renderHighlight();
        }
    }

    /**
     * The list's renderer, once its code has loaded
     * @returns The renderer, or undefined until then
     */
    function getRenderer(): MenuList.MenuListRenderer | undefined {
        if (!renderer && menuList) { renderer = menuList.createMenuListRenderer(list, idPrefix, pick); }
        return renderer;
    }

    /**
     * Whether the list can open now. Until its code is in the list stays
     * closed, so the keys act as for a closed list; the latest opening asked
     * for runs once the code is in, if the field still has the focus and
     * nothing closed the list meanwhile. A failed load is told in a toast and
     * tried again at the next opening.
     * @param open - The opening to run later
     * @returns True to open now
     */
    function canOpen(open: () => void): boolean {
        if (getRenderer()) { return true; }
        pendingOpen = open;
        if (waitingForList) { return false; }
        waitingForList = true;
        loadMenuList().then(() => {
            waitingForList = false;
            const replay = pendingOpen;
            pendingOpen = undefined;
            if (replay && document.activeElement === input) { replay(); }
        }).catch((error: unknown) => {
            waitingForList = false;
            pendingOpen = undefined;
            toastLoadFailure('the search menu')(error);
        });
        return false;
    }

    function renderHighlight(): void {
        for (const [index, option] of optionElements.entries()) {
            option?.setAttribute('aria-selected', String(index === highlighted));
        }
        const active = optionElements[highlighted];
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
        optionElements = rows.render(suggestions);
        const isOpen = suggestions.length > 0;
        const { isMenu, isGrid } = getListLayout(mode, suggestions, menu.rootLayout);
        list.classList.toggle('hidden', !isOpen);
        list.classList.toggle('search-suggestions--menu', isMenu);
        list.classList.toggle('search-suggestions--grid', isGrid);
        list.setAttribute(ARIA_LABEL, isMenu ? 'Search options' : 'Item suggestions');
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
        mode = entries.length > 0 ? next : CLOSED;
        suggestions = entries;
        highlighted = resolveHighlight(entries, highlight);
        renderList();
    }

    function close(): void {
        browsing = false;
        pendingOpen = undefined;
        show(CLOSED, []);
    }

    /** The list is about to open (not redraw): the menu may settle what it shows while open */
    function opening(): void {
        if (mode.kind === 'closed') { menu.onOpen?.(); }
    }

    function openRoot(highlight = -1): void {
        if (!canOpen(() => { openRoot(highlight); })) { return; }
        opening();
        show({ kind: 'root' }, menu.getRootMenu(), highlight);
    }

    function submenuQuery(): string {
        return getSubmenuQuery(input.value, submenuBase);
    }

    function submenuEntries(submenu: Submenu): readonly Suggestion[] {
        return [{ kind: 'back', label: submenu.title }, ...submenu.getEntries(submenuQuery())];
    }

    function typedEntries(value: string): readonly Suggestion[] {
        return getTypedSuggestions(value, getNames(), menu.getActions(value));
    }

    function openSubmenu(submenu: Submenu, highlight: number): void {
        if (!canOpen(() => { openSubmenu(submenu, highlight); })) { return; }
        opening();
        show({ kind: 'submenu', submenu }, submenuEntries(submenu), highlight);
    }

    function showTyped(value: string, highlight = -1): void {
        // Replayed from the text in the field then
        if (!canOpen(update)) { return; }
        opening();
        show({ kind: 'typing' }, typedEntries(value), highlight);
    }

    function update(): void {
        const value = input.value;
        if (mode.kind === 'submenu') {
            openSubmenu(mode.submenu, -1);
            return;
        }
        if (value === acceptedValue) {
            close();
            return;
        }
        acceptedValue = undefined;
        if (!value.trim()) {
            // Clearing the text while a list is open brings back the menu
            if (mode.kind === 'closed') { close(); } else { openRoot(); }
            return;
        }
        showTyped(value);
    }

    /** Redraw an open list (counts or rows changed), keeping the highlight on the same row */
    function refresh(): void {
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
        show(mode, entries, keepHighlight(suggestions, highlighted, entries));
    }

    function dispatchInput(): void {
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    /** Clear the field after a pick that the typed text was only looking for */
    function clearTypedText(): void {
        acceptedValue = '';
        input.value = '';
        close();
    }

    function goBack(): void {
        mode = { kind: 'root' };
        if (input.value !== submenuBase) {
            // Put back the search the submenu filter was typed after
            input.value = submenuBase;
            acceptedValue = undefined;
            dispatchInput();
        }
        openRoot();
    }

    function acceptAction(action: ActionSuggestion): void {
        // Stays open: a row that is not available can only be read
        if (action.disabled) { return; }
        if (action.keepOpen && mode.kind !== 'submenu') {
            // Picked in place: the search text stays and narrows the counts
            action.accept();
            refresh();
            return;
        }
        if (mode.kind === 'typing') {
            // A shop found by its name: the text was only looking for it
            clearTypedText();
            action.accept();
            dispatchInput();
            menu.onCommit?.();
            return;
        }
        const restore = mode.kind === 'submenu' && input.value !== submenuBase;
        if (restore) {
            input.value = submenuBase;
            acceptedValue = submenuBase;
        }
        close();
        action.accept();
        if (restore) { dispatchInput(); }
        menu.onCommit?.();
    }

    function accept(suggestion: Suggestion): void {
        switch (suggestion.kind) {
            case 'name': {
                acceptedValue = suggestion.name;
                input.value = suggestion.name;
                close();
                dispatchInput();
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
                acceptAction(suggestion.action);
                return;
            }
            case 'toggle': {
                // Ticked in place, keeping the search text, like a category
                suggestion.toggle();
                refresh();
                return;
            }
            case 'submenu': {
                submenuBase = input.value;
                openSubmenu(suggestion.submenu, 1);
                return;
            }
            case 'back': {
                goBack();
                return;
            }
            case 'heading': {
                return;
            }
        }
    }

    function moveHighlight(step: 1 | -1): void {
        highlighted = stepHighlight(suggestions, highlighted, step);
        renderHighlight();
    }

    function openMenu(submenuId?: string): void {
        input.focus();
        const entry = submenuId === undefined
            ? undefined
            : menu.getRootMenu().find(candidate => candidate.kind === 'submenu' && candidate.submenu.id === submenuId);
        if (entry?.kind === 'submenu') {
            submenuBase = input.value;
            openSubmenu(entry.submenu, 1);
            return;
        }
        openRoot();
    }

    const handleMenuKeys = createMenuKeyHandler({
        input,
        menu,
        moveHighlight,
        accept,
        close,
        goBack,
        refresh,
        getMode: () => mode,
        getSuggestions: () => suggestions,
        getHighlighted: () => highlighted,
        getSubmenuQuery: submenuQuery,
        openRoot: () => { openRoot(); },
    });

    function handleKeydown(event: KeyboardEvent): boolean {
        // Escape also drops an opening still waiting for the list's code
        if (event.key === 'Escape') { pendingOpen = undefined; }
        return handleMenuKeys(event);
    }

    input.addEventListener('input', update);
    input.addEventListener('blur', () => {
        if (!browsing) { close(); }
    });
    input.addEventListener('focus', () => { browsing = false; });
    // The first touch in an open list (a tap or a scroll) makes room for it: the field
    // lets go of focus, which hides a phone's keyboard, and the list grows to fit
    list.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'touch' || mode.kind === 'closed' || document.activeElement !== input) { return; }
        browsing = true;
        input.blur();
    });
    // The on-screen keyboard opening or closing resizes the visual viewport
    const fitList = (): void => { fitAboveKeyboard(list); };
    globalThis.visualViewport?.addEventListener('resize', fitList);
    globalThis.visualViewport?.addEventListener('scroll', fitList);
    // A click means browsing: show the menu (typing switches to suggestions)
    input.addEventListener('click', () => {
        if (mode.kind === 'closed') { openRoot(); }
    });

    return { handleKeydown, close, openMenu, refresh };
}
