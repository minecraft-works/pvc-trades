/**
 * Add / Edit form view for the Personal Bookmarks dialog, including optional
 * linked Overworld ↔ Nether portal coordinates with ideal ÷8 / ×8 prefill.
 *
 * @module bookmarks/bookmark-form-view
 */

import { html, type TemplateResult } from 'lit-html';

import type { WorldId } from '../contracts/primitives.js';
import { getWorldDisplayName } from '../map/worlds.js';
import { extraIcon, type ExtraIconName } from '../rendering/icons-extra.js';
import {
    type BookmarkDraft,
    type BookmarkItem,
    type BookmarkLinked,
    colorForCoords,
    idealLinkedCoords,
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

export type FormField = 'label' | 'x' | 'y' | 'z' | 'linkedX' | 'linkedY' | 'linkedZ';

/** Mutable form state for the top Add / Edit form */
export interface FormState {
    editingId: string | undefined;
    fromMap: boolean;
    label: string;
    world: WorldId;
    x: string;
    y: string;
    z: string;
    color: string;
    showLinked: boolean;
    linkedX: string;
    linkedY: string;
    linkedZ: string;
    error: string;
}

/** Validated form output ready for the store */
export interface ValidatedForm {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly linked: BookmarkLinked | undefined;
}

export interface FormHandlers {
    readonly onInput: (field: FormField, value: string) => void;
    readonly onToggleWorld: () => void;
    readonly onShowLinked: () => void;
    readonly onCalcLinked: () => void;
    readonly onRemoveLinked: () => void;
    readonly onSubmit: (event: SubmitEvent) => void;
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
 * Validate the current form state into primary + optional linked coordinates
 * @param form - Current form values
 * @returns Error string or validated coordinates
 */
export function validateForm(form: Readonly<FormState>): string | ValidatedForm {
    const x = parseIntCoord(form.x, -WORLD_BORDER, WORLD_BORDER);
    if (x === undefined) { return 'Enter a valid whole number for X.'; }
    const y = parseIntCoord(form.y, MIN_Y, MAX_Y);
    if (y === undefined) { return `Enter a whole number for Y (${String(MIN_Y)} to ${String(MAX_Y)}).`; }
    const z = parseIntCoord(form.z, -WORLD_BORDER, WORLD_BORDER);
    if (z === undefined) { return 'Enter a valid whole number for Z.'; }
    const linkedTarget = linkedWorldFor(form.world);
    const hasLinkedInput = form.showLinked && (form.linkedX.trim() !== '' || form.linkedZ.trim() !== '');
    if (!linkedTarget || !hasLinkedInput) { return { x, y, z, linked: undefined }; }
    const lx = parseIntCoord(form.linkedX, -WORLD_BORDER, WORLD_BORDER);
    if (lx === undefined) { return `Enter a valid whole number for linked ${getWorldDisplayName(linkedTarget)} X.`; }
    const ly = parseIntCoord(form.linkedY, MIN_Y, MAX_Y);
    if (ly === undefined) { return `Enter a whole number for linked Y (${String(MIN_Y)} to ${String(MAX_Y)}).`; }
    const lz = parseIntCoord(form.linkedZ, -WORLD_BORDER, WORLD_BORDER);
    if (lz === undefined) { return `Enter a valid whole number for linked ${getWorldDisplayName(linkedTarget)} Z.`; }
    return { x, y, z, linked: { x: lx, y: ly, z: lz, world: linkedTarget } };
}

/**
 * Fresh form state for adding a bookmark
 * @param draft - Optional prefilled coordinates from the map
 * @returns Initial form state
 */
export function freshForm(draft?: BookmarkDraft): FormState {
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
        showLinked: false,
        linkedX: '',
        linkedY: String(DEFAULT_WEB_Y),
        linkedZ: '',
        error: '',
    };
}

/**
 * Build edit form state from an existing bookmark
 * @param item - Bookmark to edit
 * @returns Populated form state
 */
export function editFormFor(item: BookmarkItem): FormState {
    return {
        editingId: item.id,
        fromMap: false,
        label: item.label ?? '',
        world: item.world,
        x: String(item.x),
        y: String(item.y),
        z: String(item.z),
        color: colorForCoords(item.x, item.z, item.world),
        showLinked: item.linked !== undefined,
        linkedX: item.linked === undefined ? '' : String(item.linked.x),
        linkedY: String(item.linked?.y ?? DEFAULT_WEB_Y),
        linkedZ: item.linked === undefined ? '' : String(item.linked.z),
        error: '',
    };
}

/**
 * Recompute automatic geometric colour from form coordinates
 * @param form - Updated form state
 * @returns Form state with refreshed colour
 */
export function withAutoColor(form: FormState): FormState {
    const x = parseIntCoord(form.x, -WORLD_BORDER, WORLD_BORDER);
    const z = parseIntCoord(form.z, -WORLD_BORDER, WORLD_BORDER);
    if (x === undefined || z === undefined) { return form; }
    return { ...form, color: colorForCoords(x, z, form.world) };
}

/**
 * Prefill linked coordinates with the ideal ÷8 / ×8 portal math
 * @param form - Current form state
 * @returns Updated form state with calculated linked coords
 */
export function withCalculatedLinked(form: FormState): FormState {
    const x = parseIntCoord(form.x, -WORLD_BORDER, WORLD_BORDER);
    const z = parseIntCoord(form.z, -WORLD_BORDER, WORLD_BORDER);
    const y = parseIntCoord(form.y, MIN_Y, MAX_Y) ?? DEFAULT_WEB_Y;
    if (x === undefined || z === undefined) { return { ...form, error: 'Enter X and Z first to calculate portal coordinates.' }; }
    const ideal = idealLinkedCoords(x, y, z, form.world);
    if (!ideal) { return form; }
    return { ...form, showLinked: true, linkedX: String(ideal.x), linkedY: String(ideal.y), linkedZ: String(ideal.z), error: '' };
}

/**
 * Optional linked Overworld ↔ Nether portal row
 * @param form - Current form state
 * @param handlers - Form event handlers
 * @returns Template or empty string when primary world is the End
 */
function linkedRowTemplate(form: Readonly<FormState>, handlers: FormHandlers): TemplateResult | string {
    const target = linkedWorldFor(form.world);
    if (!target) { return ''; }
    const targetName = getWorldDisplayName(target);
    if (!form.showLinked) {
        return html`<div class="bookmark-linked-toggle-row">
            <button id="bookmark-link-toggle" type="button" class="bookmark-link-toggle" @click=${handlers.onShowLinked}>
                ${extraIcon(WORLD_ICONS[target])}<span>+ Link ${targetName} portal</span>
            </button>
        </div>`;
    }
    const ratioLabel = target === 'the_nether' ? '÷8' : '×8';
    return html`<div class="bookmark-linked-row">
        <span class="bookmark-linked-world" title=${`${targetName} portal`}>${extraIcon(WORLD_ICONS[target])}</span>
        <input id="bookmark-linked-x-input" type="number" step="1" class="dialog-input bookmark-coord-input"
            placeholder="X" aria-label=${`Linked ${targetName} X coordinate`} .value=${form.linkedX}
            @input=${(event: Event) => { handlers.onInput('linkedX', inputValue(event)); }}>
        <input id="bookmark-linked-y-input" type="number" step="1" min=${MIN_Y} max=${MAX_Y} class="dialog-input bookmark-coord-input bookmark-coord-y"
            placeholder="Y" aria-label=${`Linked ${targetName} Y coordinate`} .value=${form.linkedY}
            @input=${(event: Event) => { handlers.onInput('linkedY', inputValue(event)); }}>
        <input id="bookmark-linked-z-input" type="number" step="1" class="dialog-input bookmark-coord-input"
            placeholder="Z" aria-label=${`Linked ${targetName} Z coordinate`} .value=${form.linkedZ}
            @input=${(event: Event) => { handlers.onInput('linkedZ', inputValue(event)); }}>
        <button id="bookmark-linked-calc" type="button" class="dialog-button bookmark-linked-calc"
            title=${`Prefill ideal ${targetName} portal coordinates (${ratioLabel})`}
            aria-label=${`Calculate ${targetName} coordinates`}
            @click=${handlers.onCalcLinked}>${ratioLabel}</button>
        <button id="bookmark-linked-remove" type="button" class="icon-button"
            title="Remove linked portal" aria-label="Remove linked portal"
            @click=${handlers.onRemoveLinked}>×</button>
    </div>`;
}

/**
 * Render the Add / Edit bookmark form
 * @param form - Current form state
 * @param handlers - Form event handlers
 * @returns Template
 */
export function formTemplate(form: Readonly<FormState>, handlers: FormHandlers): TemplateResult {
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
            ${linkedRowTemplate(form, handlers)}
            ${form.error ? html`<p class="bookmark-form-error" role="alert">${form.error}</p>` : ''}
        </form>
    `;
}
