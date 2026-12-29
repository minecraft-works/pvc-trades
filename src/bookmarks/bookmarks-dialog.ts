/**
 * Personal Bookmarks Dialog
 *
 * Lazy-loaded modal (`#bookmarks-dialog`) for managing personal bookmarks:
 * - Compact Add / Edit form (one line on desktop; 2-row grid on mobile with
 *   colour + label on row 1, world toggle + X/Y/Z on row 2, and submit button
 *   spanning both rows on the right)
 * - Icon-only dimension toggle (Overworld → Nether → End), matching the map
 * - Automatic geometric emissive colour derived from coordinates
 * - List of all bookmarks with enable/disable toggle, Show on map, Edit, Copy,
 *   and Delete with Undo.
 *
 * @module bookmarks/bookmarks-dialog
 */

import { html, type TemplateResult } from 'lit-html';

import { DIALOG_IDS } from '../constants/selectors.js';
import type { WorldId } from '../contracts/primitives.js';
import { copyText } from '../dialogs/copy-dialog.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { getWorldDisplayName } from '../map/worlds.js';
import { icon } from '../rendering/icons.js';
import { extraIcon, type ExtraIconName } from '../rendering/icons-extra.js';
import { renderTemplate } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import type { BookmarksStore } from '../stores/bookmarks-store.js';
import {
    bookmarkDisplayLabel,
    type BookmarkDraft,
    type BookmarkItem,
    colorForCoords,
    isBookmarkEnabled,
} from './bookmark-item.js';

const WORLD_CYCLE: readonly WorldId[] = ['overworld', 'the_nether', 'the_end'];
const WORLD_ICONS: Readonly<Record<WorldId, ExtraIconName>> = {
    overworld: 'worldOverworld',
    the_nether: 'worldNether',
    the_end: 'worldEnd',
};

const WORLD_BORDER = 30_000_000;
const MIN_Y = -64;
const MAX_Y = 320;

/** Dependencies for {@link createBookmarksDialog} */
export interface BookmarksDialogDeps {
    readonly bookmarksStore: BookmarksStore;
    readonly showOnMap: (bookmark: BookmarkItem) => void;
}

/** Public API of the lazy Bookmarks dialog */
export interface BookmarksDialog {
    readonly open: (draft?: BookmarkDraft) => void;
    readonly edit: (id: string) => void;
    readonly openAt: (id: string) => void;
}

type FormField = 'label' | 'x' | 'y' | 'z';

/** Mutable form state for the top Add / Edit form */
interface FormState {
    /** Existing bookmark id when editing; undefined when adding */
    editingId: string | undefined;
    /** True when opened from a map right-click: hide the list and close on Add */
    fromMap: boolean;
    label: string;
    world: WorldId;
    x: string;
    y: string;
    z: string;
    color: string;
    error: string;
}

interface FormHandlers {
    readonly onInput: (field: FormField, value: string) => void;
    readonly onToggleWorld: () => void;
    readonly onSubmit: (event: SubmitEvent) => void;
    readonly onCancel: () => void;
}

interface RowActions {
    readonly onToggleEnabled: (item: BookmarkItem) => void;
    readonly onShowOnMap: (item: BookmarkItem) => void;
    readonly onEdit: (item: BookmarkItem) => void;
    readonly onCopy: (item: BookmarkItem) => void;
    readonly onDelete: (item: BookmarkItem) => void;
}

const dialogElement = (): HTMLDialogElement | null => document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.BOOKMARKS}`);
const bodyElement = (): HTMLElement | null => document.querySelector<HTMLElement>('#bookmarks-content');
const inputValue = (event: Event): string => (event.currentTarget instanceof HTMLInputElement ? event.currentTarget.value : '');

/**
 * Next world in the Overworld → Nether → End cycle
 * @param current - Current world id
 * @returns Next world id
 */
function nextWorld(current: WorldId): WorldId {
    const index = WORLD_CYCLE.indexOf(current);
    return WORLD_CYCLE[(index + 1) % WORLD_CYCLE.length] ?? 'overworld';
}

/**
 * Parse a required integer coordinate within bounds
 * @param raw - Input text
 * @param min - Minimum inclusive
 * @param max - Maximum inclusive
 * @returns Integer value, or undefined if invalid
 */
function parseIntCoord(raw: string, min: number, max: number): number | undefined {
    const trimmed = raw.trim();
    if (trimmed === '' || !/^-?\d+$/u.test(trimmed)) { return undefined; }
    const value = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(value) && value >= min && value <= max ? value : undefined;
}

/**
 * Validate the current form state into coordinates or an error message
 * @param form - Current form values
 * @returns Error string or validated coordinates
 */
function validateForm(form: Readonly<FormState>): string | { readonly x: number; readonly y: number; readonly z: number } {
    const x = parseIntCoord(form.x, -WORLD_BORDER, WORLD_BORDER);
    if (x === undefined) { return 'Enter a valid whole number for X.'; }
    const y = parseIntCoord(form.y, MIN_Y, MAX_Y);
    if (y === undefined) { return `Enter a whole number for Y (${String(MIN_Y)} to ${String(MAX_Y)}).`; }
    const z = parseIntCoord(form.z, -WORLD_BORDER, WORLD_BORDER);
    if (z === undefined) { return 'Enter a valid whole number for Z.'; }
    return { x, y, z };
}

const DEFAULT_WEB_Y = 128;

/**
 * Fresh form state for adding a bookmark
 * @param draft - Optional prefilled coordinates from the map
 * @returns Initial form state
 */
function freshForm(draft?: BookmarkDraft): FormState {
    const world = draft?.world ?? 'overworld';
    const x = draft === undefined ? 0 : Math.round(draft.x);
    const z = draft === undefined ? 0 : Math.round(draft.z);
    return {
        world,
        editingId: undefined,
        fromMap: draft !== undefined,
        label: draft?.label ?? '',
        x: draft === undefined ? '' : String(x),
        y: String(draft?.y === undefined ? DEFAULT_WEB_Y : Math.round(draft.y)),
        z: draft === undefined ? '' : String(z),
        color: colorForCoords(x, z, world),
        error: '',
    };
}

/**
 * Recompute automatic geometric colour from form coordinates
 * @param form - Updated form state
 * @returns Form state with refreshed colour
 */
function withAutoColor(form: FormState): FormState {
    const x = parseIntCoord(form.x, -WORLD_BORDER, WORLD_BORDER);
    const z = parseIntCoord(form.z, -WORLD_BORDER, WORLD_BORDER);
    if (x === undefined || z === undefined) { return form; }
    return { ...form, color: colorForCoords(x, z, form.world) };
}

/**
 * Render the Add / Edit bookmark form
 * @param form - Current form state
 * @param handlers - Form event handlers
 * @returns Template
 */
function formTemplate(form: Readonly<FormState>, handlers: FormHandlers): TemplateResult {
    const isEditing = form.editingId !== undefined;
    const worldName = getWorldDisplayName(form.world);
    const nextName = getWorldDisplayName(nextWorld(form.world));
    const worldTitle = `${worldName} — click to switch to ${nextName}`;
    const swatchStyle = `--bm-color: ${form.color}`;
    return html`
        <form class="bookmark-form" @submit=${handlers.onSubmit} novalidate>
            <div class="bookmark-form-grid">
                <div class="bookmark-label-group">
                    <span id="bookmark-color-preview" class="bookmark-swatch" style=${swatchStyle} aria-hidden="true"></span>
                    <input id="bookmark-label-input" type="text" class="dialog-input bookmark-label-input" maxlength="80"
                        placeholder="Label (optional)" aria-label="Bookmark label"
                        .value=${form.label} @input=${(event: Event) => { handlers.onInput('label', inputValue(event)); }}>
                </div>
                <div class="bookmark-coords-group">
                    <button id="bookmark-world-toggle" type="button" class="icon-button bookmark-world-toggle"
                        data-world=${form.world} title=${worldTitle} aria-label=${worldTitle}
                        @click=${handlers.onToggleWorld}>${extraIcon(WORLD_ICONS[form.world])}</button>
                    <input id="bookmark-x-input" type="number" step="1" class="dialog-input bookmark-coord-input" required
                        placeholder="X" aria-label="X coordinate" .value=${form.x} @input=${(event: Event) => { handlers.onInput('x', inputValue(event)); }}>
                    <input id="bookmark-y-input" type="number" step="1" min=${MIN_Y} max=${MAX_Y} class="dialog-input bookmark-coord-input bookmark-coord-y" required
                        placeholder="Y" aria-label="Y coordinate" .value=${form.y} @input=${(event: Event) => { handlers.onInput('y', inputValue(event)); }}>
                    <input id="bookmark-z-input" type="number" step="1" class="dialog-input bookmark-coord-input" required
                        placeholder="Z" aria-label="Z coordinate" .value=${form.z} @input=${(event: Event) => { handlers.onInput('z', inputValue(event)); }}>
                </div>
                <div class="bookmark-submit-group">
                    <button type="submit" class="dialog-button dialog-button--primary bookmark-submit-btn" aria-label=${isEditing ? 'Save bookmark' : 'Add bookmark'}>${isEditing ? 'Save' : 'Add'}</button>
                    ${isEditing ? html`<button type="button" class="dialog-button" @click=${handlers.onCancel}>Cancel</button>` : ''}
                </div>
            </div>
            ${form.error ? html`<p class="bookmark-form-error" role="alert">${form.error}</p>` : ''}
        </form>
    `;
}

/**
 * Render one bookmark row in the list
 * @param item - Bookmark item
 * @param editingId - Currently edited bookmark id
 * @param actions - Row action callbacks
 * @returns Template
 */
function rowTemplate(item: BookmarkItem, editingId: string | undefined, actions: RowActions): TemplateResult {
    const enabled = isBookmarkEnabled(item);
    const title = bookmarkDisplayLabel(item);
    const coords = `${String(item.x)}, ${String(item.y)}, ${String(item.z)}`;
    const isEditing = editingId === item.id;
    const swatchStyle = `--bm-color: ${item.color}`;
    return html`
        <div class="dialog-row bookmark-row ${enabled ? '' : 'bookmark-row--disabled'} ${isEditing ? 'bookmark-row--editing' : ''}" data-bookmark-id=${item.id}>
            <input type="checkbox" class="bookmark-enabled-toggle" .checked=${enabled}
                aria-label=${enabled ? `Hide ${title} on map and in-game` : `Show ${title} on map and in-game`}
                title=${enabled ? 'Shown on map and in-game (click to hide)' : 'Hidden from map and in-game (click to show)'}
                @change=${() => { actions.onToggleEnabled(item); }}>
            <span class="bookmark-swatch" style=${swatchStyle} aria-hidden="true"></span>
            <div class="bookmark-row-info">
                <span class="bookmark-row-label">${title}</span>
                <span class="bookmark-row-coords" title=${getWorldDisplayName(item.world)}>${extraIcon(WORLD_ICONS[item.world])}<span>${coords}</span></span>
            </div>
            <div class="bookmark-row-actions">
                <button type="button" class="icon-button" title="Show on map" aria-label=${`Show ${title} on map`}
                    @click=${() => { actions.onShowOnMap(item); }}>${icon('pin')}</button>
                <button type="button" class="icon-button" title="Edit bookmark" aria-label=${`Edit ${title}`}
                    @click=${() => { actions.onEdit(item); }}>${extraIcon('pencil')}</button>
                <button type="button" class="icon-button" title="Copy coordinates" aria-label=${`Copy ${title} coordinates`}
                    @click=${() => { actions.onCopy(item); }}>${extraIcon('copy')}</button>
                <button type="button" class="icon-button bookmark-delete-btn" title="Delete bookmark" aria-label=${`Delete ${title}`}
                    @click=${() => { actions.onDelete(item); }}>${icon('trash')}</button>
            </div>
        </div>
    `;
}

/**
 * Render the empty state or list of bookmarks
 * @param items - Bookmarks to render
 * @param editingId - Currently edited bookmark id
 * @param actions - Row action callbacks
 * @returns Template
 */
function listTemplate(items: readonly BookmarkItem[], editingId: string | undefined, actions: RowActions): TemplateResult {
    if (items.length === 0) {
        return html`<div class="bookmarks-empty">
            <p>No bookmarks yet</p>
            <p class="bookmarks-hint">Use <code>/pvctrades bookmark add</code> in-game, right-click the map, or add one above.</p>
        </div>`;
    }
    return html`<div class="dialog-rows bookmarks-list">${items.map(item => rowTemplate(item, editingId, actions))}</div>`;
}

/**
 * Copy a bookmark's coordinates and toast on success
 * @param item - Bookmark item
 */
function copyBookmarkCoords(item: BookmarkItem): void {
    const text = `${String(item.x)} ${String(item.y)} ${String(item.z)}`;
    void copyText(text, { label: 'Coordinates' }).then((copied) => {
        if (copied) { showToast({ message: `Copied ${text}` }); }
    });
}

/**
 * Validate and persist the form to the bookmarks store
 * @param store - Bookmarks store
 * @param form - Current form state
 * @returns Error message on invalid coordinates, or undefined on success
 */
function saveForm(store: BookmarksStore, form: Readonly<FormState>): string | undefined {
    const coords = validateForm(form);
    if (typeof coords === 'string') { return coords; }
    const { x, y, z } = coords;
    const color = colorForCoords(x, z, form.world);
    if (form.editingId === undefined) {
        store.add({ x, y, z, color, world: form.world, label: form.label });
    } else {
        store.update(form.editingId, { x, y, z, color, world: form.world, label: form.label });
    }
    return undefined;
}

/**
 * Create the Bookmarks dialog controller
 * @param deps - Store and map callback
 * @returns Dialog controller
 */
export function createBookmarksDialog(deps: BookmarksDialogDeps): BookmarksDialog {
    const { bookmarksStore, showOnMap } = deps;
    let form = freshForm();

    const rowActions: RowActions = {
        onToggleEnabled: (target) => { bookmarksStore.update(target.id, { disabled: isBookmarkEnabled(target) }); },
        onShowOnMap: (target) => { dialogElement()?.close(); showOnMap(target); },
        onEdit: (target) => { startEdit(target); },
        onCopy: copyBookmarkCoords,
        onDelete: (target) => {
            const removed = bookmarksStore.remove(target.id);
            if (!removed) { return; }
            if (form.editingId === target.id) { form = freshForm(); }
            showToast({ message: `Deleted ${bookmarkDisplayLabel(removed)}`, action: { label: 'Undo', run: () => { bookmarksStore.restore(removed); } } });
        },
    };

    const formHandlers: FormHandlers = {
        onInput: (field, value) => {
            const next = { ...form, [field]: value, error: '' };
            form = field === 'x' || field === 'z' ? withAutoColor(next) : next;
            if (field === 'x' || field === 'z') {
                document.querySelector<HTMLElement>('#bookmark-color-preview')?.style.setProperty('--bm-color', form.color);
            }
        },
        onToggleWorld: () => { form = withAutoColor({ ...form, world: nextWorld(form.world), error: '' }); render(); },
        onSubmit: (event) => { event.preventDefault(); submitForm(); },
        onCancel: () => { form = freshForm(); render(); },
    };

    function render(): void {
        const host = bodyElement();
        if (!host) { return; }
        dialogElement()?.classList.toggle('app-dialog--tall', !form.fromMap);
        renderTemplate(html`${formTemplate(form, formHandlers)}${form.fromMap ? '' : listTemplate(bookmarksStore.getAll(), form.editingId, rowActions)}`, host);
    }

    function submitForm(): void {
        const error = saveForm(bookmarksStore, form);
        if (error !== undefined) { form = { ...form, error }; render(); return; }
        const closeAfter = form.fromMap;
        form = freshForm();
        if (closeAfter) { dialogElement()?.close(); return; }
        render();
    }

    function startEdit(item: BookmarkItem): void {
        form = { editingId: item.id, fromMap: false, label: item.label ?? '', world: item.world, x: String(item.x), y: String(item.y), z: String(item.z), color: colorForCoords(item.x, item.z, item.world), error: '' };
        render();
        document.querySelector<HTMLInputElement>('#bookmark-label-input')?.focus();
    }

    bookmarksStore.onChange(() => { if (dialogElement()?.open === true && !form.fromMap) { render(); } });

    return {
        open: (draft) => {
            form = freshForm(draft);
            openDialog(DIALOG_IDS.BOOKMARKS, () => {
                render();
                if (draft !== undefined) { document.querySelector<HTMLInputElement>('#bookmark-label-input')?.focus(); }
            });
        },
        edit: (id) => { const item = bookmarksStore.get(id); if (item) { openDialog(DIALOG_IDS.BOOKMARKS, () => { startEdit(item); }); } },
        openAt: (id) => {
            form = freshForm();
            openDialog(DIALOG_IDS.BOOKMARKS, render);
            document.querySelector<HTMLButtonElement>(`.bookmark-row[data-bookmark-id="${CSS.escape(id)}"] button[title="Show on map"]`)?.focus();
        },
    };
}
