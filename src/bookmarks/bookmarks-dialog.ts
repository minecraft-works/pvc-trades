/**
 * Personal Bookmarks Dialog
 *
 * Lazy-loaded modal (`#bookmarks-dialog`) for managing personal bookmarks:
 * - Top Add form (`bookmark-form-view.ts`) — strictly for adding new bookmarks
 * - In-place editing directly on each bookmark row (never reusing the Add row)
 * - Simple linking of an existing Overworld bookmark with an existing Nether
 *   bookmark (merging labels and keeping the Overworld colour), plus unlinking
 * - Enable/disable toggle, Show on map, Copy, and Delete with Undo.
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
    type AddFormHandlers,
    addFormTemplate,
    type BookmarkFieldsState,
    editFieldsFor,
    freshAddForm,
    type InlineEditHandlers,
    inlineEditRowTemplate,
    linkPickerTemplate,
    nextWorld,
    validateCoords,
    withAutoColor,
    WORLD_ICONS,
} from './bookmark-form-view.js';
import {
    bookmarkDisplayLabel,
    type BookmarkDraft,
    type BookmarkItem,
    colorForCoords,
    isBookmarkEnabled,
    linkableBookmarksFor,
    linkedWorldFor,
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
    readonly onStartLink: (item: BookmarkItem) => void;
    readonly onPickLink: (sourceId: string, targetId: string) => void;
    readonly onCancelLink: () => void;
    readonly onUnlink: (item: BookmarkItem) => void;
    readonly onCopy: (item: BookmarkItem) => void;
    readonly onDelete: (item: BookmarkItem) => void;
}

interface ListViewState {
    readonly items: readonly BookmarkItem[];
    readonly editing: { readonly id: string; readonly form: BookmarkFieldsState } | undefined;
    readonly linkingId: string | undefined;
    readonly editHandlers: InlineEditHandlers;
    readonly actions: RowActions;
}

const dialogElement = (): HTMLDialogElement | null => document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.BOOKMARKS}`);
const bodyElement = (): HTMLElement | null => document.querySelector<HTMLElement>('#bookmarks-content');

/**
 * Render the Link or Unlink action button for a bookmark row
 * @param item - Bookmark item
 * @param candidates - Unlinked opposite-world bookmarks
 * @param actions - Row action callbacks
 * @returns Button template or empty string
 */
function linkActionButton(item: BookmarkItem, candidates: readonly BookmarkItem[], actions: RowActions): TemplateResult | string {
    const title = bookmarkDisplayLabel(item);
    if (item.linked !== undefined) {
        const unlinkLabel = `Unlink ${title}`;
        return html`<button type="button" class="icon-button bookmark-unlink-btn" title="Unlink Overworld and Nether bookmarks"
            aria-label=${unlinkLabel} @click=${() => { actions.onUnlink(item); }}>${extraIcon('unlink')}</button>`;
    }
    const opposite = linkedWorldFor(item.world);
    if (!opposite || candidates.length === 0) { return ''; }
    const oppositeName = getWorldDisplayName(opposite);
    const linkTitle = `Link with ${oppositeName} bookmark`;
    const linkLabel = `Link ${title} with ${oppositeName} bookmark`;
    return html`<button type="button" class="icon-button bookmark-link-btn" title=${linkTitle}
        aria-label=${linkLabel} @click=${() => { actions.onStartLink(item); }}>${extraIcon('link')}</button>`;
}

/**
 * Render one bookmark row (normal, inline-editing, or with inline link picker)
 * @param item - Bookmark item
 * @param state - List view state
 * @returns Template
 */
function rowTemplate(item: BookmarkItem, state: ListViewState): TemplateResult {
    const { items, editing, linkingId, editHandlers, actions } = state;
    if (editing?.id === item.id) {
        return inlineEditRowTemplate(item.id, editing.form, editHandlers);
    }
    const enabled = isBookmarkEnabled(item);
    const title = bookmarkDisplayLabel(item);
    const coords = `${String(item.x)}, ${String(item.y)}, ${String(item.z)}`;
    const linked = item.linked;
    const candidates = linkableBookmarksFor(item, items);
    const isLinking = linkingId === item.id && candidates.length > 0;
    const swatchStyle = `--bm-color: ${item.color}`;
    return html`
        <div class="dialog-row bookmark-row ${enabled ? '' : 'bookmark-row--disabled'} ${isLinking ? 'bookmark-row--linking' : ''}" data-bookmark-id=${item.id}>
            <div class="bookmark-row-main">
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
                    ${linkActionButton(item, candidates, actions)}
                    <button type="button" class="icon-button" title="Edit bookmark" aria-label=${`Edit ${title}`}
                        @click=${() => { actions.onEdit(item); }}>${extraIcon('pencil')}</button>
                    <button type="button" class="icon-button" title="Copy coordinates" aria-label=${`Copy ${title} coordinates`}
                        @click=${() => { actions.onCopy(item); }}>${extraIcon('copy')}</button>
                    <button type="button" class="icon-button bookmark-delete-btn" title="Delete bookmark" aria-label=${`Delete ${title}`}
                        @click=${() => { actions.onDelete(item); }}>${icon('trash')}</button>
                </div>
            </div>
            ${isLinking ? linkPickerTemplate(item, candidates, targetId => { actions.onPickLink(item.id, targetId); }, actions.onCancelLink) : ''}
        </div>
    `;
}

/**
 * Render the empty state or list of bookmarks
 * @param state - List view state
 * @returns Template
 */
function listTemplate(state: ListViewState): TemplateResult {
    if (state.items.length === 0) {
        return html`<div class="bookmarks-empty">
            <p>No bookmarks yet</p>
            <p class="bookmarks-hint">Use <code>/pvctrades bookmark add</code> in-game, right-click the map, or add one above.</p>
        </div>`;
    }
    return html`<div class="dialog-rows bookmarks-list">${state.items.map(item => rowTemplate(item, state))}</div>`;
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

interface DialogControllerState {
    addForm: BookmarkFieldsState;
    editing: { id: string; form: BookmarkFieldsState } | undefined;
    linkingId: string | undefined;
}

function buildDialogHandlers(
    state: DialogControllerState,
    deps: BookmarksDialogDeps,
    render: () => void,
    startEdit: (item: BookmarkItem) => void,
): { readonly addHandlers: AddFormHandlers; readonly editHandlers: InlineEditHandlers; readonly rowActions: RowActions } {
    const { bookmarksStore, showOnMap } = deps;
    const addHandlers: AddFormHandlers = {
        onInput: (field, value) => {
            const next = { ...state.addForm, [field]: value, error: '' };
            state.addForm = field === 'x' || field === 'z' ? withAutoColor(next) : next;
            if (field === 'x' || field === 'z') { document.querySelector<HTMLElement>('#bookmark-color-preview')?.style.setProperty('--bm-color', state.addForm.color); }
        },
        onToggleWorld: () => { state.addForm = withAutoColor({ ...state.addForm, world: nextWorld(state.addForm.world), error: '' }); render(); },
        onSubmit: (event) => {
            event.preventDefault();
            const coords = validateCoords(state.addForm);
            if (typeof coords === 'string') { state.addForm = { ...state.addForm, error: coords }; render(); return; }
            bookmarksStore.add({ x: coords.x, y: coords.y, z: coords.z, color: colorForCoords(coords.x, coords.z, state.addForm.world), world: state.addForm.world, label: state.addForm.label });
            const closeAfter = state.addForm.fromMap;
            state.addForm = freshAddForm();
            if (closeAfter) { dialogElement()?.close(); return; }
            render();
        },
    };
    const editHandlers: InlineEditHandlers = {
        onInput: (field, value) => {
            if (!state.editing) { return; }
            const next = { ...state.editing.form, [field]: value, error: '' };
            state.editing = { id: state.editing.id, form: field === 'x' || field === 'z' ? withAutoColor(next) : next };
            if (field === 'x' || field === 'z') { document.querySelector<HTMLElement>('.bookmark-inline-edit .bookmark-edit-swatch')?.style.setProperty('--bm-color', state.editing.form.color); }
        },
        onToggleWorld: () => { if (state.editing) { state.editing = { id: state.editing.id, form: withAutoColor({ ...state.editing.form, world: nextWorld(state.editing.form.world), error: '' }) }; render(); } },
        onSave: (event) => {
            event.preventDefault();
            if (!state.editing) { return; }
            const coords = validateCoords(state.editing.form);
            if (typeof coords === 'string') { state.editing = { id: state.editing.id, form: { ...state.editing.form, error: coords } }; render(); return; }
            const { id, form } = state.editing;
            state.editing = undefined;
            bookmarksStore.update(id, { x: coords.x, y: coords.y, z: coords.z, color: colorForCoords(coords.x, coords.z, form.world), world: form.world, label: form.label });
            render();
        },
        onCancel: () => { state.editing = undefined; render(); },
    };
    const rowActions: RowActions = {
        onToggleEnabled: (target) => { bookmarksStore.update(target.id, { disabled: isBookmarkEnabled(target) }); },
        onShowOnMap: (target) => { dialogElement()?.close(); showOnMap(target); },
        onEdit: startEdit,
        onStartLink: (target) => { state.editing = undefined; state.linkingId = state.linkingId === target.id ? undefined : target.id; render(); },
        onPickLink: (sourceId, targetId) => {
            state.linkingId = undefined;
            const merged = bookmarksStore.link(sourceId, targetId);
            if (merged) { showToast({ message: `Linked ${bookmarkDisplayLabel(merged)}` }); }
            render();
        },
        onCancelLink: () => { state.linkingId = undefined; render(); },
        onUnlink: (target) => {
            const split = bookmarksStore.unlink(target.id);
            if (split) { showToast({ message: `Unlinked ${bookmarkDisplayLabel(split.primary)}` }); }
            render();
        },
        onCopy: copyBookmarkCoords,
        onDelete: (target) => {
            const removed = bookmarksStore.remove(target.id);
            if (!removed) { return; }
            if (state.editing?.id === target.id) { state.editing = undefined; }
            if (state.linkingId === target.id) { state.linkingId = undefined; }
            showToast({ message: `Deleted ${bookmarkDisplayLabel(removed)}`, action: { label: 'Undo', run: () => { bookmarksStore.restore(removed); } } });
        },
    };
    return { addHandlers, editHandlers, rowActions };
}

/**
 * Create the Bookmarks dialog controller
 * @param deps - Store and map callback
 * @returns Dialog controller
 */
export function createBookmarksDialog(deps: BookmarksDialogDeps): BookmarksDialog {
    const { bookmarksStore } = deps;
    const state: DialogControllerState = { addForm: freshAddForm(), editing: undefined, linkingId: undefined };

    function render(): void {
        const host = bodyElement();
        if (!host) { return; }
        dialogElement()?.classList.toggle('app-dialog--tall', !state.addForm.fromMap);
        const list = state.addForm.fromMap
            ? ''
            : listTemplate({ editHandlers, items: bookmarksStore.getAll(), editing: state.editing, linkingId: state.linkingId, actions: rowActions });
        renderTemplate(html`${addFormTemplate(state.addForm, addHandlers)}${list}`, host);
    }

    function startEdit(item: BookmarkItem): void {
        state.linkingId = undefined;
        state.editing = { id: item.id, form: editFieldsFor(item) };
        render();
        document.querySelector<HTMLInputElement>('.bookmark-inline-edit .bookmark-edit-label')?.focus();
    }

    const { addHandlers, editHandlers, rowActions } = buildDialogHandlers(state, deps, render, startEdit);
    bookmarksStore.onChange(() => { if (dialogElement()?.open === true && !state.addForm.fromMap) { render(); } });

    return {
        open: (draft) => {
            state.addForm = freshAddForm(draft); state.editing = undefined; state.linkingId = undefined;
            openDialog(DIALOG_IDS.BOOKMARKS, () => {
                render();
                if (draft !== undefined) { document.querySelector<HTMLInputElement>('#bookmark-label-input')?.focus(); }
            });
        },
        edit: (id) => {
            const item = bookmarksStore.get(id);
            if (!item) { return; }
            state.addForm = freshAddForm();
            openDialog(DIALOG_IDS.BOOKMARKS, () => { startEdit(item); });
        },
        openAt: (id) => {
            state.addForm = freshAddForm(); state.editing = undefined; state.linkingId = undefined;
            openDialog(DIALOG_IDS.BOOKMARKS, render);
            document.querySelector<HTMLButtonElement>(`.bookmark-row[data-bookmark-id="${CSS.escape(id)}"] button[title="Show on map"]`)?.focus();
        },
    };
}
