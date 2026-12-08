/**
 * The Exchange rates and Flips dialogs, each opened from its own header
 * button: the shared dialog shell (ADR-036) around the Rates panel
 * (rates-panel.ts: what an amount of one currency is worth in every other) or the
 * flips list (flips-panel.ts).
 *
 * @module dialogs/rates-flips-dialogs
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import type { CurrencyGraph } from '../valuation/currency-graph.js';
import { type FlipAlertDeps, renderFlipAlertToggle } from './flip-alert-toggle.js';
import { type FlipsPanelDeps, renderFlipsPanel } from './flips-panel.js';
import { renderRatesPanel } from './rates-panel.js';

/** What the Flips dialog needs: the list's callbacks and the alert's bell */
export interface FlipsDialogDeps extends FlipsPanelDeps {
    /** The flip alert's switch (ADR-044) */
    readonly alert: FlipAlertDeps;
}

/** What a dialog's shell shows besides its title */
interface ShellOptions {
    /** Note shown in the body instead of content */
    readonly hint?: string | undefined;
    /** Header actions, before the ✕ */
    readonly actions?: TemplateResult;
}

/**
 * Fill a dialog with its header and a body that takes the focus on opening
 * @param dialog - The dialog; its title's ID is `<name>-title`, as index.html labels it
 * @param name - Short name: "rates" or "flips"
 * @param title - Heading
 * @param options - Hint and header actions
 * @returns The body, to fill
 */
function renderShell(dialog: HTMLDialogElement, name: string, title: string, options: ShellOptions = {}): HTMLElement | undefined {
    const { hint, actions } = options;
    const note = hint === undefined ? nothing : html`<p class="dialog-hint">${hint}</p>`;
    replaceContent(dialog, html`<header class="dialog-header"><h2 id="${name}-title" class="dialog-title">${title}</h2>${actions ?? nothing}<button type="button" class="dialog-close" aria-label="Close">${icon('close')}</button></header>
        <div id="${name}-body" class="dialog-body" tabindex="-1" autofocus>${note}</div>`);
    dialog.querySelector('.dialog-close')?.addEventListener('click', () => { dialog.close(); });
    return dialog.querySelector<HTMLElement>('.dialog-body') ?? undefined;
}

/**
 * Render the Exchange rates dialog: what an amount of one currency is worth in every other
 * @param dialog - The rates dialog
 * @param graph - Exchange rates between currencies, or undefined before the first data load
 */
export function renderRatesDialog(dialog: HTMLDialogElement, graph: CurrencyGraph | undefined): void {
    let hint: string | undefined;
    if (!graph) {
        hint = 'No price data available';
    } else if (graph.currencies.length === 0) {
        hint = 'No exchange rates yet: too few shops trade currencies with each other.';
    }
    const body = renderShell(dialog, 'rates', 'Exchange Rates', { hint });
    if (graph && hint === undefined && body) { renderRatesPanel(body, graph); }
}

/**
 * Render the Flips dialog: profitable round trips between shops, with the
 * flip alert's bell in the header. Flips do not depend on exchange rates, so
 * the list shows even without any rate.
 * @param dialog - The flips dialog
 * @param deps - The flips, what their buttons do and the alert's switch
 */
export function renderFlipsDialog(dialog: HTMLDialogElement, deps: FlipsDialogDeps): void {
    const body = renderShell(dialog, 'flips', 'Flips', { actions: html`<span class="flips-alert"></span>` });
    const bell = dialog.querySelector<HTMLElement>('.flips-alert');
    if (bell) { renderFlipAlertToggle(bell, deps.alert); }
    if (body) { renderFlipsPanel(body, deps); }
}
