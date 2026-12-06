/**
 * The help dialog: what the table's columns and symbols mean, the search and
 * the keys. Loaded on demand (ADR-021) by app/help-setup.ts; its content is
 * the data in help-content.ts, rendered on the first opening.
 *
 * @module dialogs/help-dialog
 */

import { html, type TemplateResult } from 'lit-html';

import { DIALOG_IDS } from '../constants.js';
import { getElement } from '../rendering/dom.js';
import { replaceContent } from '../rendering/render.js';
import { openDialog } from './dialog-utilities.js';
import { HELP_SECTIONS, type HelpEntry, type HelpSection } from './help-content.js';

let rendered = false;

/**
 * One line: the sample, or for an icon or a colour the words a screen reader reads instead
 * @param entry - Help entry
 * @returns Term and description
 */
function entryTemplate(entry: HelpEntry): TemplateResult {
    const term = entry.name === undefined
        ? entry.sample
        : html`<span aria-hidden="true">${entry.sample}</span><span class="visually-hidden">${entry.name}</span>`;
    return html`<div class="help-entry"><dt class="help-sample">${term}</dt><dd>${entry.text}</dd></div>`;
}

/**
 * A section with its heading
 * @param section - Help section
 * @returns The section
 */
function sectionTemplate(section: HelpSection): TemplateResult {
    const titleId = `help-section-${section.id}`;
    return html`
        <section class="help-section" aria-labelledby=${titleId}>
            <h3 id=${titleId} class="dialog-section-title">${section.title}</h3>
            <dl class="help-list">${section.entries.map(entry => entryTemplate(entry))}</dl>
        </section>
    `;
}

/** Fill the dialog and wire its ✕, the first time it opens */
function renderOnce(): void {
    if (rendered) { return; }
    rendered = true;
    const dialog = getElement<HTMLDialogElement>(DIALOG_IDS.HELP);
    replaceContent(getElement('help-content'), html`${HELP_SECTIONS.map(section => sectionTemplate(section))}`);
    getElement('close-help').addEventListener('click', () => { dialog.close(); });
}

/** Open the help dialog */
export function openHelp(): void {
    openDialog(DIALOG_IDS.HELP, renderOnce);
}
