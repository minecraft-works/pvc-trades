/**
 * Pure model of a search field menu: its rows, open states, the typed
 * suggestions and keyboard highlight rules (see autocomplete.ts).
 *
 * @module quick-search/menu-model
 */

import { QUICK_SEARCH } from '../constants/thresholds.js';
import { parseExactQuery, rankSuggestions } from '../search/query.js';

/** Colour family of a scope option: item lens, shop/owner, or trade filter */
export type ScopeTone = 'what' | 'who' | 'how';

/**
 * A suggestion that runs an action instead of filling in the field, e.g.
 * "show only this shop".
 */
export interface ActionSuggestion {
    readonly label: string;
    /** Muted text after the label */
    readonly detail: string;
    /** Read out instead of the detail, e.g. "25 trades" for a bare count */
    readonly spokenDetail?: string;
    /** Accessible description of what accepting does */
    readonly actionLabel: string;
    readonly tone: ScopeTone;
    /** Already active: shown with a check mark */
    readonly current?: boolean;
    /** Nothing to show for it right now: dimmed */
    readonly empty?: boolean;
    /** Not available: dimmed, announced as disabled, and picking it does nothing (it stays in the keyboard order, so it can be read) */
    readonly disabled?: boolean;
    /** Picked in place from a menu: it stays open, like a filter row */
    readonly keepOpen?: boolean;
    /** A match of the typed text (a shop named by it), like an item name: ↓ from the field goes to it, not into the results */
    readonly completes?: boolean;
    readonly accept: () => void;
}

/** A list the menu can drill into */
export interface Submenu {
    readonly id: string;
    readonly title: string;
    /** Grid for short labels (lenses), list for long ones (shops) */
    readonly layout: 'list' | 'grid';
    /** Entries for the text typed since opening it */
    readonly getEntries: (query: string) => readonly MenuEntry[];
}

/** A row of a field menu */
export type MenuEntry =
    | { readonly kind: 'action'; readonly action: ActionSuggestion }
    | {
        readonly kind: 'toggle';
        readonly label: string;
        /** Muted text, e.g. the keyboard shortcut */
        readonly detail: string;
        readonly title: string;
        readonly checked: boolean;
        readonly toggle: () => void;
    }
    | {
        readonly kind: 'submenu';
        readonly label: string;
        readonly detail: string;
        readonly tone: ScopeTone;
        readonly submenu: Submenu;
    }
    | {
        readonly kind: 'heading';
        readonly label: string;
        /** Stable name of the section the heading starts, for the layout (e.g. "biomes") */
        readonly section?: string;
    }
    | {
        /** A search made earlier: picking it restores it; Delete or its ✕ forgets it */
        readonly kind: 'recent';
        /** Stable identity, e.g. the search's URL query */
        readonly id: string;
        readonly label: string;
        /** Read out, e.g. "buying elytra, paying diamond" */
        readonly spoken: string;
        readonly restore: () => void;
        readonly forget: () => void;
    };

/** A recent search in a field menu */
export type RecentRow = Extract<MenuEntry, { kind: 'recent' }>;

/** Lenses, shops and filters a field offers besides item names */
export interface FieldMenu {
    /** Rows listed after the item names for typed text */
    readonly getActions: (query: string) => readonly MenuEntry[];
    /** Rows of the menu opened by a click or Alt+↓ */
    readonly getRootMenu: () => readonly MenuEntry[];
    /** Grid for a menu of short tiles (the categories); list by default */
    readonly rootLayout?: 'list' | 'grid';
    /** Remove the field's last pill (Backspace in an empty field); true if one was removed */
    readonly removeLast?: () => boolean;
    /** Called after a pick that makes the search (an item name, a shop, a recent search), see recent-menu.ts */
    readonly onCommit?: () => void;
    /** Called when the list opens, before its rows are asked for (not when an open list redraws) */
    readonly onOpen?: () => void;
}

/** A row of the open list: a menu row, an item name, or the way back from a submenu */
export type Suggestion =
    | MenuEntry
    | { readonly kind: 'name'; readonly name: string }
    | { readonly kind: 'back'; readonly label: string };

/** A row that can be highlighted and picked (anything but a heading) */
export type Selectable = Exclude<Suggestion, { kind: 'heading' }>;

/** What the list shows: nothing, suggestions for typed text, the menu or a submenu */
export type Mode =
    | { readonly kind: 'closed' }
    | { readonly kind: 'typing' }
    | { readonly kind: 'root' }
    | { readonly kind: 'submenu'; readonly submenu: Submenu };

/** A field without lenses, shops or filters: item names only */
export const NO_MENU: FieldMenu = { getActions: () => [], getRootMenu: () => [] };

/** The list is closed */
export const CLOSED: Mode = { kind: 'closed' };

/**
 * Whether a row can be highlighted: headings only label a section
 * @param suggestion - Row of the list, if any
 * @returns True for a row that can be picked
 */
function isSelectable(suggestion: Suggestion | undefined): suggestion is Selectable {
    return suggestion !== undefined && suggestion.kind !== 'heading';
}

/**
 * Index to highlight when a list is shown with a wanted highlight: kept
 * within the list and moved off a heading (to the next row, else the one
 * before), so aria-activedescendant always names an option.
 * @param suggestions - Rows of the list
 * @param wanted - Wanted index; -1 for no highlight
 * @returns Index of a selectable row, or -1
 */
export function resolveHighlight(suggestions: readonly Suggestion[], wanted: number): number {
    if (wanted < 0) { return -1; }
    const start = Math.min(wanted, suggestions.length - 1);
    for (let index = start; index < suggestions.length; index++) {
        if (isSelectable(suggestions[index])) { return index; }
    }
    for (let index = start - 1; index >= 0; index--) {
        if (isSelectable(suggestions[index])) { return index; }
    }
    return -1;
}

/**
 * What makes a row the same row after a redraw (the rows are rebuilt each time)
 * @param row - A row that can be picked
 * @returns Its identity
 */
function rowKey(row: Selectable): string {
    switch (row.kind) {
        case 'name': {
            return `name\u0000${row.name}`;
        }
        case 'action': {
            return `action\u0000${row.action.tone}\u0000${row.action.label}`;
        }
        case 'submenu': {
            return `submenu\u0000${row.submenu.id}`;
        }
        case 'recent': {
            return `recent\u0000${row.id}`;
        }
        case 'toggle':
        case 'back': {
            return `${row.kind}\u0000${row.label}`;
        }
    }
}

/**
 * Index to highlight when an open list redraws (counts changed, a recent
 * search was forgotten): the same row, wherever it moved, so Enter keeps
 * picking what is highlighted. A row that is gone hands the highlight to its
 * neighbour in the same section (the next one, else the one before); only
 * an emptied section falls back to the same place in the list.
 * @param previous - Rows before the redraw
 * @param highlighted - Highlighted index in them; -1 for none
 * @param next - Rows after the redraw
 * @returns Index of a selectable row in `next`, or -1
 */
export function keepHighlight(previous: readonly Suggestion[], highlighted: number, next: readonly Suggestion[]): number {
    const row = previous[highlighted];
    if (!isSelectable(row)) { return resolveHighlight(next, highlighted); }
    const keys = next.map(candidate => (isSelectable(candidate) ? rowKey(candidate) : undefined));
    const find = (candidate: Selectable): number => keys.indexOf(rowKey(candidate));
    const same = find(row);
    if (same !== -1) { return same; }
    for (const step of [1, -1]) {
        for (let index = highlighted + step; isSelectable(previous[index]); index += step) {
            const neighbour = previous[index];
            const found = isSelectable(neighbour) ? find(neighbour) : -1;
            if (found !== -1) { return found; }
        }
    }
    return resolveHighlight(next, highlighted);
}

/**
 * Index after moving the highlight one row (↓/↑), skipping headings. Moving
 * up from the first row leaves the list (-1); moving down from the last row
 * stays put.
 * @param suggestions - Rows of the list
 * @param current - Highlighted index; -1 for none
 * @param step - 1 for down, -1 for up
 * @returns The new highlighted index
 */
export function stepHighlight(suggestions: readonly Suggestion[], current: number, step: 1 | -1): number {
    let next = current + step;
    while (next >= 0 && next < suggestions.length && !isSelectable(suggestions[next])) { next += step; }
    if (next >= suggestions.length) { return current; }
    return Math.max(-1, next);
}

/**
 * Rows for typed text: up to a few matching item names, then the field's menu
 * @param value - Text in the field
 * @param names - Unique item names to suggest from
 * @param actions - The field's menu rows for the text
 * @returns Rows of the list
 */
export function getTypedSuggestions(value: string, names: readonly string[], actions: readonly MenuEntry[]): readonly Suggestion[] {
    // An exact query ("emerald") or a single letter only needs the menu, not names
    const wantsNames = parseExactQuery(value) === undefined && value.trim().length >= QUICK_SEARCH.MIN_SUGGESTION_CHARS;
    const limit = actions.length > 0 ? QUICK_SEARCH.MAX_SUGGESTIONS_WITH_MENU : QUICK_SEARCH.MAX_SUGGESTIONS;
    const ranked = wantsNames ? rankSuggestions(names, value, limit) : [];
    // Nothing to add when the only name suggestion is exactly what was typed
    const shown = ranked.length === 1 && ranked[0]?.toLowerCase() === value.trim().toLowerCase() ? [] : ranked;
    return [...shown.map((name): Suggestion => ({ kind: 'name', name })), ...actions];
}

/**
 * Text typed since a submenu opened: only that filters the submenu
 * @param value - Text in the field
 * @param base - Text in the field when the submenu opened
 * @returns The submenu's filter text
 */
export function getSubmenuQuery(value: string, base: string): string {
    return value.startsWith(base) ? value.slice(base.length) : '';
}

/**
 * How the open list looks: a menu (anything but bare item names); whether
 * its rows are a grid of tiles (the root's layout, or the submenu's own); and
 * whether it is the field's wide panel, which every menu of a field with a
 * grid menu is, its submenus too, so it keeps its place and width when a
 * submenu opens
 * @param mode - What the list shows
 * @param suggestions - Rows of the list
 * @param rootLayout - Layout of the field's menu
 * @returns Menu, grid and panel flags
 */
export function getListLayout(mode: Mode, suggestions: readonly Suggestion[], rootLayout: FieldMenu['rootLayout']): { isMenu: boolean; isGrid: boolean; isPanel: boolean } {
    // While typing, the field's menu follows the item names
    const isMenu = mode.kind === 'root' || mode.kind === 'submenu' || suggestions.some(suggestion => suggestion.kind !== 'name');
    const isPanel = isMenu && rootLayout === 'grid';
    const isGrid = mode.kind === 'submenu' ? mode.submenu.layout === 'grid' : isPanel;
    return { isMenu, isGrid, isPanel };
}
