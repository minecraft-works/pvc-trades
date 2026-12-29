/**
 * Personal Bookmarks Dialog
 *
 * Lazy-loaded modal (`#bookmarks-dialog`) for managing personal bookmarks:
 * - Compact Add / Edit form (`bookmark-form-view.ts`) with optional linked
 *   Overworld ↔ Nether portal coordinates
 * - Automatic geometric emissive colour derived from coordinates
 * - List of all bookmarks with enable/disable toggle, Show on map, Edit, Copy,
 *   and Delete with Undo.
 *
 * @module bookmarks/bookmarks-dialog
 */

import { html, type TemplateResult } from 'lit-html';

import { DIALOG_IDS } from '../constants/selectors.js';
import { copyText } from '../dialogs/copy-dialog.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { getWorldDisplayName } from '../map/worlds.js';
import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { renderTemplate } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import type { BookmarksStore } from '../stores/bookmarks-store.js';
import {
    editFormFor,
    type FormHandlers,
    type FormState,
    formTemplate,
    freshForm,
    nextWorld,
    validateForm,
    withAutoColor,
    withCalculatedLinked,
    WORLD_ICONS,
} from './bookmark-form-view.js';
import {
    bookmarkDisplayLabel,
    type BookmarkDraft,
    type BookmarkItem,
    colorForCoords,
    isBookmarkEnabled,
} from './bookmark-item.js';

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

interface RowActions {
    readonly onToggleEnabled: (item: BookmarkItem) => void;
    readonly onShowOnMap: (item: BookmarkItem) => void;
    readonly onEdit: (item: BookmarkItem) => void;
    readonly onCopy: (item: BookmarkItem) => void;
    readonly onDelete: (item: BookmarkItem) => void;
}

const dialogElement = (): HTMLDialogElement | null => document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.BOOKMARKS}`);
const bodyElement = (): HTMLElement | null => document.querySelector<HTMLElement>('#bookmarks-content');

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
    const linked = item.linked;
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
                <span class="bookmark-row-coords" title=${getWorldDisplayName(item.world)}>
                    ${extraIcon(WORLD_ICONS[item.world])}<span>${coords}</span>
                    ${linked ? html`<span class="bookmark-row-linked-sep" aria-hidden="true">·</span>${extraIcon(WORLD_ICONS[linked.world])}<span>${String(linked.x)}, ${String(linked.y)}, ${String(linked.z)}</span>` : ''}
                </span>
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
    const validated = validateForm(form);
    if (typeof validated === 'string') { return validated; }
    const { x, y, z, linked } = validated;
    const color = colorForCoords(x, z, form.world);
    if (form.editingId === undefined) {
        store.add({ x, y, z, color, linked, world: form.world, label: form.label });
    } else {
        store.update(form.editingId, { x, y, z, color, linked, world: form.world, label: form.label });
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
        onToggleWorld: () => { form = withAutoColor({ ...form, world: nextWorld(form.world), showLinked: false, linkedX: '', linkedZ: '', error: '' }); render(); },
        onShowLinked: () => { form = { ...form, showLinked: true, error: '' }; render(); document.querySelector<HTMLInputElement>('#bookmark-linked-x-input')?.focus(); },
        onCalcLinked: () => { form = withCalculatedLinked(form); render(); },
        onRemoveLinked: () => { form = { ...form, showLinked: false, linkedX: '', linkedZ: '', error: '' }; render(); },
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
        form = editFormFor(item);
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
