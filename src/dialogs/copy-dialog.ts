/**
 * Copying text for the player: the one way every copy action (a cart or
 * watchlist link, the route, a row's location, chat line or advert, a
 * pairing link) puts text on the clipboard (ADR-031). When the browser
 * refuses (no permission, no clipboard on a page that is not secure, or the
 * click's permission spent while a share sheet or code loaded), the text is
 * not lost: a small dialog shows it selected in a read-only field, to copy by
 * hand, with a Copy button that tries again from a fresh click. Opened with
 * `openDialog()`, also over another modal: closing it gives the focus back
 * where it was (ADR-066 §7). Loaded with the code that copies, which is lazy
 * (ADR-021).
 *
 * @module dialogs/copy-dialog
 */

import { html, type TemplateResult } from 'lit-html';

import { icon } from '../rendering/icons.js';
import { renderTemplate } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { openDialog } from './dialog-utilities.js';

const DIALOG_ID = 'copy-dialog';

/** Lines the field shows: a link wraps over a few, a route's coordinates scroll past the last */
const FIELD_ROWS = { MIN: 3, MAX: 8 } as const;

/** What a copy is, and what tells the player it worked */
export interface CopyOptions {
    /** What the text is, in a few words ("Cart link"): the dialog's subtitle and the field's name */
    readonly label: string;
    /** The toast once the clipboard has it; left out when the caller shows its own (the row menu's "Copied") */
    readonly success?: string;
    /**
     * Runs just before the dialog opens: what the copy was chosen in (a menu)
     * closes first and gives the focus back, so the dialog gives it back there
     */
    readonly beforeFallback?: () => void;
}

/** The text the dialog shows */
interface Shown {
    readonly text: string;
    readonly options: CopyOptions;
    /** Its Copy button was refused too */
    readonly refused: boolean;
}

/**
 * Put text on the clipboard
 * @param text - The text
 * @returns Whether the clipboard took it
 */
async function writeToClipboard(text: string): Promise<boolean> {
    try {
        // Throws as well where the page has no clipboard (not a secure context)
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}

/**
 * The dialog element, added to the page on first use
 * @returns The dialog
 */
function getDialogElement(): HTMLDialogElement {
    const existing = document.querySelector<HTMLDialogElement>(`#${DIALOG_ID}`);
    if (existing) { return existing; }
    const dialog = document.createElement('dialog');
    dialog.id = DIALOG_ID;
    dialog.className = 'app-dialog copy-dialog';
    dialog.setAttribute('aria-labelledby', 'copy-title');
    document.body.append(dialog);
    return dialog;
}

/**
 * The dialog's field
 * @param dialog - The dialog
 * @returns The field, once drawn
 */
function getField(dialog: HTMLDialogElement): HTMLTextAreaElement | undefined {
    return dialog.querySelector<HTMLTextAreaElement>('.copy-dialog-text') ?? undefined;
}

/**
 * Select the whole text, ready for Ctrl+C or a long press
 * @param field - The field
 */
function selectAll(field: HTMLTextAreaElement): void {
    field.select();
    // iOS selects nothing on select() in a read-only field
    field.setSelectionRange(0, field.value.length);
}

/**
 * The field took the focus (on opening, or tabbed back to): select it all again
 * @param event - The focus event
 */
function onFieldFocus(event: Event): void {
    if (event.currentTarget instanceof HTMLTextAreaElement) { selectAll(event.currentTarget); }
}

/**
 * The dialog's content
 * @param shown - The text and what it is
 * @param actions - What its buttons do
 * @param actions.close - Closes the dialog
 * @param actions.copy - Tries the clipboard again
 * @returns The template
 */
function dialogTemplate(shown: Shown, actions: { readonly close: () => void; readonly copy: () => void }): TemplateResult {
    const { text, options, refused } = shown;
    const rows = Math.min(FIELD_ROWS.MAX, Math.max(FIELD_ROWS.MIN, text.split('\n').length));
    const how = 'It is selected: press Ctrl+C (⌘C on a Mac), or long-press it and choose Copy.';
    const hint = refused ? `The browser refused again. ${how}` : `The browser didn’t let the page copy it. ${how}`;
    return html`
        <header class="dialog-header">
            <h2 id="copy-title" class="dialog-title">Copy<span class="dialog-subtitle">${options.label}</span></h2>
            <button type="button" class="dialog-close" aria-label="Close" @click=${actions.close}>${icon('close')}</button>
        </header>
        <div class="dialog-body copy-dialog-body">
            <p id="copy-hint" class="dialog-hint" aria-live="polite">${hint}</p>
            <textarea class="dialog-input copy-dialog-text" readonly autofocus spellcheck="false" rows=${rows}
                aria-label=${options.label} aria-describedby="copy-hint" .value=${text} @focus=${onFieldFocus}></textarea>
        </div>
        <div class="dialog-footer">
            <button type="button" class="dialog-button dialog-button--primary copy-dialog-copy" @click=${actions.copy}>Copy</button>
        </div>
    `;
}

/**
 * Show text to copy by hand, selected
 * @param text - The text
 * @param options - What it is
 */
function showCopyDialog(text: string, options: CopyOptions): void {
    const dialog = getDialogElement();
    const draw = (shown: Shown): void => {
        const copy = async (): Promise<void> => {
            if (await writeToClipboard(shown.text)) {
                dialog.close();
                showToast({ message: options.success ?? 'Copied' });
                return;
            }
            draw({ ...shown, refused: true });
            const field = getField(dialog);
            if (field) {
                field.focus();
                selectAll(field);
            }
        };
        renderTemplate(dialogTemplate(shown, { close: () => { dialog.close(); }, copy: () => { void copy(); } }), dialog);
    };
    openDialog(dialog, () => { draw({ text, options, refused: false }); });
    // Open already (a second copy refused while it showed): the new text, selected
    const field = getField(dialog);
    if (field) { selectAll(field); }
}

/**
 * Copy text to the clipboard: the toast `success` says it worked; when the
 * browser refuses, a dialog shows the text selected, to copy by hand
 * @param text - The text
 * @param options - What it is, the toast, and what closes before the dialog opens
 * @returns True when the clipboard has it; false when the dialog shows it
 */
export async function copyText(text: string, options: CopyOptions): Promise<boolean> {
    if (await writeToClipboard(text)) {
        if (options.success !== undefined) { showToast({ message: options.success }); }
        return true;
    }
    options.beforeFallback?.();
    showCopyDialog(text, options);
    return false;
}
