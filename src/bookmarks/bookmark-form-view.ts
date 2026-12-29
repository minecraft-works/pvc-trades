/**
 * Forms and inline pickers for the Personal Bookmarks dialog:
 * - Top Add form (only for adding new bookmarks, optional label, Y=128 default)
 * - In-place row edit form (edits a bookmark directly inside its row)
 * - Inline link picker (links an Overworld bookmark with a Nether bookmark)
 *
 * @module bookmarks/bookmark-form-view
 */

import { html, type TemplateResult } from 'lit-html';

import type { WorldId } from '../contracts/primitives.js';
import { getWorldDisplayName } from '../map/worlds.js';
import { extraIcon, type ExtraIconName } from '../rendering/icons-extra.js';
import {
    bookmarkDisplayLabel,
    type BookmarkDraft,
    type BookmarkItem,
    colorForCoords,
    linkedWorldFor,
} from './bookmark-item.js';

const WORLD_CYCLE: readonly WorldId[] = ['overworld', 'the_nether', 'the_end'];
export const WORLD_ICONS: Readonly<Record<WorldId, ExtraIconName>> = {
    overworld: 'worldOverworld',
    the_nether: 'worldNether',
    the_end: 'worldEnd',
};

const WORLD_BORDER = 30_000_000;
const MIN_Y = -64;
const MAX_Y = 320;
const DEFAULT_WEB_Y = 128;

export type CoordField = 'label' | 'x' | 'y' | 'z';

/** Mutable form state for either the top Add row or an in-place row editor */
export interface BookmarkFieldsState {
    fromMap: boolean;
    label: string;
    world: WorldId;
    x: string;
    y: string;
    z: string;
    color: string;
    error: string;
}

/** Validated coordinates ready for the store */
export interface ValidatedCoords {
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

export interface AddFormHandlers {
    readonly onInput: (field: CoordField, value: string) => void;
    readonly onToggleWorld: () => void;
    readonly onSubmit: (event: SubmitEvent) => void;
}

export interface InlineEditHandlers {
    readonly onInput: (field: CoordField, value: string) => void;
    readonly onToggleWorld: () => void;
    readonly onSave: (event: SubmitEvent) => void;
    readonly onCancel: () => void;
}

const inputValue = (event: Event): string => (event.currentTarget instanceof HTMLInputElement ? event.currentTarget.value : '');

/**
 * Next world in the Overworld → Nether → End cycle
 * @param current - Current world id
 * @returns Next world id
 */
export function nextWorld(current: WorldId): WorldId {
    const index = WORLD_CYCLE.indexOf(current);
    return WORLD_CYCLE[(index + 1) % WORLD_CYCLE.length] ?? 'overworld';
}

function parseIntCoord(raw: string, min: number, max: number): number | undefined {
    const trimmed = raw.trim();
    if (trimmed === '' || !/^-?\d+$/u.test(trimmed)) { return undefined; }
    const value = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(value) && value >= min && value <= max ? value : undefined;
}

/**
 * Validate coordinate fields into whole numbers or an error message
 * @param form - Form field values
 * @returns Error string or validated coordinates
 */
export function validateCoords(form: Readonly<BookmarkFieldsState>): string | ValidatedCoords {
    const x = parseIntCoord(form.x, -WORLD_BORDER, WORLD_BORDER);
    if (x === undefined) { return 'Enter a valid whole number for X.'; }
    const y = parseIntCoord(form.y, MIN_Y, MAX_Y);
    if (y === undefined) { return `Enter a whole number for Y (${String(MIN_Y)} to ${String(MAX_Y)}).`; }
    const z = parseIntCoord(form.z, -WORLD_BORDER, WORLD_BORDER);
    if (z === undefined) { return 'Enter a valid whole number for Z.'; }
    return { x, y, z };
}

/**
 * Fresh form state for adding a bookmark
 * @param draft - Optional prefilled coordinates from the map
 * @returns Initial form state
 */
export function freshAddForm(draft?: BookmarkDraft): BookmarkFieldsState {
    const world = draft?.world ?? 'overworld';
    const x = draft === undefined ? 0 : Math.round(draft.x);
    const z = draft === undefined ? 0 : Math.round(draft.z);
    return {
        world,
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
 * Build in-place edit state from an existing bookmark
 * @param item - Bookmark to edit
 * @returns Populated field state
 */
export function editFieldsFor(item: BookmarkItem): BookmarkFieldsState {
    return {
        fromMap: false,
        label: item.label ?? '',
        world: item.world,
        x: String(item.x),
        y: String(item.y),
        z: String(item.z),
        color: colorForCoords(item.x, item.z, item.world),
        error: '',
    };
}

/**
 * Recompute automatic geometric colour from coordinates
 * @param form - Updated form state
 * @returns Form state with refreshed colour
 */
export function withAutoColor(form: BookmarkFieldsState): BookmarkFieldsState {
    const x = parseIntCoord(form.x, -WORLD_BORDER, WORLD_BORDER);
    const z = parseIntCoord(form.z, -WORLD_BORDER, WORLD_BORDER);
    if (x === undefined || z === undefined) { return form; }
    return { ...form, color: colorForCoords(x, z, form.world) };
}

/**
 * Render the top Add bookmark form (never reused for editing)
 * @param form - Current add form state
 * @param handlers - Add form event handlers
 * @returns Template
 */
export function addFormTemplate(form: Readonly<BookmarkFieldsState>, handlers: AddFormHandlers): TemplateResult {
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
                    <button type="submit" class="dialog-button dialog-button--primary bookmark-submit-btn" aria-label="Add bookmark">Add</button>
                </div>
            </div>
            ${form.error ? html`<p class="bookmark-form-error" role="alert">${form.error}</p>` : ''}
        </form>
    `;
}

/**
 * Render an in-place edit form directly inside a bookmark row
 * @param id - Bookmark id being edited
 * @param form - Current inline edit state
 * @param handlers - Inline edit handlers
 * @returns Template
 */
export function inlineEditRowTemplate(id: string, form: Readonly<BookmarkFieldsState>, handlers: InlineEditHandlers): TemplateResult {
    const worldName = getWorldDisplayName(form.world);
    const nextName = getWorldDisplayName(nextWorld(form.world));
    const worldTitle = `${worldName} — click to switch to ${nextName}`;
    const swatchStyle = `--bm-color: ${form.color}`;
    return html`
        <form class="dialog-row bookmark-row bookmark-row--editing bookmark-inline-edit" data-bookmark-id=${id}
            @submit=${handlers.onSave} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); handlers.onCancel(); } }} novalidate>
            <div class="bookmark-form-grid">
                <div class="bookmark-label-group">
                    <span class="bookmark-swatch bookmark-edit-swatch" style=${swatchStyle} aria-hidden="true"></span>
                    <input type="text" class="dialog-input bookmark-label-input bookmark-edit-label" maxlength="80"
                        placeholder="Label (optional)" aria-label="Edit bookmark label"
                        .value=${form.label} @input=${(event: Event) => { handlers.onInput('label', inputValue(event)); }}>
                </div>
                <div class="bookmark-coords-group">
                    <button type="button" class="icon-button bookmark-world-toggle"
                        data-world=${form.world} title=${worldTitle} aria-label=${worldTitle}
                        @click=${handlers.onToggleWorld}>${extraIcon(WORLD_ICONS[form.world])}</button>
                    <input type="number" step="1" class="dialog-input bookmark-coord-input bookmark-edit-x" required
                        placeholder="X" aria-label="Edit X coordinate" .value=${form.x} @input=${(event: Event) => { handlers.onInput('x', inputValue(event)); }}>
                    <input type="number" step="1" min=${MIN_Y} max=${MAX_Y} class="dialog-input bookmark-coord-input bookmark-coord-y bookmark-edit-y" required
                        placeholder="Y" aria-label="Edit Y coordinate" .value=${form.y} @input=${(event: Event) => { handlers.onInput('y', inputValue(event)); }}>
                    <input type="number" step="1" class="dialog-input bookmark-coord-input bookmark-edit-z" required
                        placeholder="Z" aria-label="Edit Z coordinate" .value=${form.z} @input=${(event: Event) => { handlers.onInput('z', inputValue(event)); }}>
                </div>
                <div class="bookmark-submit-group">
                    <button type="submit" class="dialog-button dialog-button--primary bookmark-edit-save" aria-label="Save bookmark">Save</button>
                    <button type="button" class="dialog-button bookmark-edit-cancel" @click=${handlers.onCancel}>Cancel</button>
                </div>
            </div>
            ${form.error ? html`<p class="bookmark-form-error" role="alert">${form.error}</p>` : ''}
        </form>
    `;
}

/**
 * Render an inline picker for linking an unlinked Overworld/Nether bookmark
 * with an existing bookmark in the opposite dimension
 * @param source - Bookmark being linked
 * @param candidates - Unlinked opposite-world bookmarks (closest first)
 * @param onPick - Called with chosen target bookmark id
 * @param onClose - Cancel linking
 * @returns Template
 */
export function linkPickerTemplate(
    source: BookmarkItem,
    candidates: readonly BookmarkItem[],
    onPick: (targetId: string) => void,
    onClose: () => void,
): TemplateResult {
    const targetWorld = linkedWorldFor(source.world);
    const worldName = targetWorld ? getWorldDisplayName(targetWorld) : '';
    return html`
        <div class="bookmark-link-picker" role="region" aria-label=${`Link with ${worldName} bookmark`}>
            <div class="bookmark-link-picker-header">
                <span>Link with ${worldName} bookmark:</span>
                <button type="button" class="icon-button" title="Cancel linking" aria-label="Cancel linking" @click=${onClose}>×</button>
            </div>
            <div class="bookmark-link-candidates">
                ${candidates.map(candidate => html`
                    <button type="button" class="bookmark-link-option" data-target-id=${candidate.id} @click=${() => { onPick(candidate.id); }}>
                        <span class="bookmark-swatch" style=${`--bm-color: ${candidate.color}`} aria-hidden="true"></span>
                        <span class="bookmark-link-option-label">${bookmarkDisplayLabel(candidate)}</span>
                        <span class="bookmark-link-option-coords">${extraIcon(WORLD_ICONS[candidate.world])}<span>${String(candidate.x)}, ${String(candidate.y)}, ${String(candidate.z)}</span></span>
                    </button>
                `)}
            </div>
        </div>
    `;
}
