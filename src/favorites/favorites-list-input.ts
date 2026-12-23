/**
 * Input on the watchlist dialog's list: remove, edit and save a watched
 * item, and add one from the add row (with item-name suggestions).
 *
 * @module favorites/favorites-list-input
 */

import { type Autocomplete, createAutocomplete } from '../quick-search/autocomplete.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import { renderAlertsBar } from './favorites-alert-fields.js';
import { type AddRowHandlers, readFavoriteRow, renderFavoritesList } from './favorites-list.js';
import { isAlerting } from './price-alerts.js';

/** What the list input needs */
export interface FavoritesListInputDeps {
    readonly favoritesStore: FavoritesStore;
    /** Item names to suggest while typing an item to watch */
    readonly getItemNames: () => readonly string[];
    /** Called after the watchlist changed (badge and search refresh) */
    readonly onChange: () => void;
    /** Called after system notifications for price alerts were turned on or off */
    readonly onAlertSettingsChange: () => void;
}

/** Rendering and input of the list */
export interface FavoritesListInput {
    /** Render the list as the dialog opens: no row being renamed, an empty add row */
    readonly open: () => void;
    /** Click delegation for the dialog's content */
    readonly handleClick: (event: Event) => void;
    /** Key delegation for the dialog's content: Enter saves a new name, Esc keeps the old one */
    readonly handleKeydown: (event: KeyboardEvent) => void;
}

/**
 * The add row's field: item-name suggestions, given once to each field the
 * template makes as it first takes the focus, and its keys: Enter adds the item unless it
 * picks a suggestion, Esc with suggestions open closes just them
 * @param getItemNames - Item names to suggest
 * @param add - Adds the item of the add row
 * @param typed - Keeps what is typed, so a redraw of the list keeps it too
 * @returns The handlers the template binds
 */
function createAddRow(getItemNames: () => readonly string[], add: (row: HTMLElement) => void, typed: (text: string) => void): AddRowHandlers {
    let suggestions: { readonly field: HTMLInputElement; readonly autocomplete: Autocomplete } | undefined;
    return {
        attach: (event) => {
            const field = event.currentTarget;
            if (field instanceof HTMLInputElement && suggestions?.field !== field) {
                suggestions = { field, autocomplete: createAutocomplete(field, getItemNames) };
            }
        },
        keydown: (event) => {
            if (!suggestions) { return; }
            const { field } = suggestions;
            if (event.key === 'Escape' && field.getAttribute('aria-expanded') === 'true') {
                event.preventDefault();
                suggestions.autocomplete.close();
                return;
            }
            if (suggestions.autocomplete.handleKeydown(event)) { return; }
            const row = field.closest<HTMLElement>('.favorites-item');
            if (event.key === 'Enter' && !event.isComposing && row) {
                event.preventDefault();
                add(row);
            }
        },
        input: (event) => {
            if (!(event.target instanceof HTMLInputElement)) { return; }
            typed(event.target.value);
            // The add row is the last one in a scrolling list: keep its suggestions in view
            event.target.parentElement?.querySelector('.search-suggestions:not(.hidden)')?.scrollIntoView({ block: 'nearest' });
        },
    };
}

/**
 * Save a renamed item; the alert setting moves with it
 * @param favoritesStore - The watchlist
 * @param originalName - The item renamed
 * @param typed - The new name as typed
 * @returns False when no name was typed (nothing saved)
 */
function saveRenamed(favoritesStore: FavoritesStore, originalName: string, typed: string): boolean {
    const itemName = typed.trim().toLowerCase();
    if (!itemName) { return false; }
    if (itemName !== originalName) {
        const alert = favoritesStore.get(originalName)?.alert;
        favoritesStore.remove(originalName);
        favoritesStore.add(itemName);
        if (alert !== undefined) { favoritesStore.update(itemName, { alert }); }
    }
    return true;
}

/**
 * Focus a control of a watched item's row
 * @param itemName - The watched item
 * @param selector - The control
 * @returns The control, if the row has it
 */
function focusRowControl(itemName: string | undefined, selector: string): HTMLElement | undefined {
    if (itemName === undefined) { return undefined; }
    const control = document.querySelector<HTMLElement>(`.favorites-item[data-item="${CSS.escape(itemName)}"] ${selector}`) ?? undefined;
    control?.focus();
    return control;
}

/** What the buttons of the list do */
interface RowActions {
    readonly remove: (itemName: string) => void;
    readonly toggleAlert: (itemName: string) => void;
    readonly startEdit: (itemName: string) => void;
    readonly save: () => void;
    readonly add: (itemRow: HTMLElement) => void;
}

/**
 * Run what the clicked button of the list does
 * @param event - The click
 * @param actions - What the buttons do
 */
function dispatchClick(event: Event, actions: RowActions): void {
    // The button, also when the click landed on its icon
    if (!(event.target instanceof Element)) { return; }
    const target = event.target.closest<HTMLElement>('button');
    if (!target) { return; }
    const itemRow = target.closest('.favorites-item');
    const itemName = target.dataset['item'];
    const is = (name: string): boolean => target.classList.contains(name);

    if (is('remove-favorite') && itemName) { actions.remove(itemName); }
    if (is('alert-favorite') && itemName) { actions.toggleAlert(itemName); }
    if (!(itemRow instanceof HTMLElement)) { return; }
    if (is('edit-favorite') && itemName) { actions.startEdit(itemName); }
    if (is('save-favorite')) { actions.save(); }
    if (is('add-favorite-btn')) { actions.add(itemRow); }
}

/**
 * Create the list's rendering and input handling
 * @param deps - Store, item names and change callback
 * @returns Render and click handlers
 */
export function createFavoritesListInput(deps: FavoritesListInputDeps): FavoritesListInput {
    const { favoritesStore } = deps;
    // The list is drawn from these and the store: a redraw drops neither a rename (the row and its typed name) nor what the add row holds
    let editing: { readonly name: string; text: string } | undefined;
    let draft = '';
    const addRow = createAddRow(deps.getItemNames, (row) => { addFromRow(row); }, (text) => { draft = text; });

    function render(): void {
        renderFavoritesList(favoritesStore, { editing, draft, addRow, onRenameInput: (text) => { if (editing) { editing.text = text; } } });
        const alertsBar = document.querySelector('#favorites-alerts-bar');
        if (alertsBar instanceof HTMLElement) {
            renderAlertsBar(alertsBar, {
                hasAlerts: () => favoritesStore.getAll().some(fav => isAlerting(fav)),
                onChange: deps.onAlertSettingsChange,
            });
        }
    }

    function afterChange(): void {
        render();
        deps.onChange();
    }

    /**
     * Turn a watched item's drop alert on or off
     * @param itemName - The watched item
     */
    function toggleAlert(itemName: string): void {
        const favorite = favoritesStore.get(itemName);
        if (!favorite) { return; }
        favoritesStore.update(itemName, { alert: !isAlerting(favorite) });
        afterChange();
    }

    /**
     * Add new item from the inline add row
     * @param itemRow - The add-row element containing the new item name
     */
    function addFromRow(itemRow: HTMLElement): void {
        const itemName = readFavoriteRow(itemRow);
        if (!itemName) { return; }
        draft = '';
        favoritesStore.add(itemName);
        afterChange();
    }

    /**
     * Rename the row being renamed, or keep its name, and show it again: the focus goes back to its rename button
     * @param save - Whether to save the name typed for it
     */
    function endEdit(save: boolean): void {
        if (!editing) { return; }
        const { name, text } = editing;
        const saved = save && saveRenamed(favoritesStore, name, text);
        editing = undefined;
        if (saved) { afterChange(); } else { render(); }
        focusRowControl(saved ? text.trim().toLowerCase() : name, '.edit-favorite');
    }

    /**
     * Start renaming a row: its name in a field, selected
     * @param itemName - The watched item
     */
    function startEdit(itemName: string): void {
        editing = { name: itemName, text: itemName };
        render();
        const input = focusRowControl(itemName, '.favorites-item-name-input');
        if (input instanceof HTMLInputElement) { input.select(); }
    }

    function handleKeydown(event: KeyboardEvent): void {
        if (!(event.target instanceof HTMLInputElement) || event.isComposing) { return; }
        const itemRow = event.target.closest<HTMLElement>('.favorites-item');
        if (!itemRow?.dataset['item'] || itemRow.dataset['item'] !== editing?.name) { return; }
        if (event.key !== 'Enter' && event.key !== 'Escape') { return; }
        // Esc keeps the old name and the dialog open
        event.preventDefault();
        endEdit(event.key === 'Enter');
    }

    function open(): void {
        editing = undefined;
        draft = '';
        render();
    }

    const actions: RowActions = {
        toggleAlert,
        startEdit,
        remove: (itemName) => { favoritesStore.remove(itemName); afterChange(); },
        save: () => { endEdit(true); },
        add: addFromRow,
    };
    return { open, handleKeydown, handleClick: (event) => { dispatchClick(event, actions); } };
}
