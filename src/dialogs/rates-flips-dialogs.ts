/**
 * The Exchange rates and Flips dialogs, each opened from its own header
 * button: the shared dialog shell (ADR-036) around the Rates panel
 * (rates-panel.ts: what an amount of one currency is worth in every other) or the
 * flips list (flips-panel.ts), with the trade chains on a second tab
 * (chains-panel.ts, ADR-047).
 *
 * @module dialogs/rates-flips-dialogs
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import type { CurrencyGraph } from '../valuation/currency-graph.js';
import { type ChainsPanelDeps, renderChainsPanel } from './chains-panel.js';
import { type FlipAlertDeps, renderFlipAlertToggle } from './flip-alert-toggle.js';
import { type FlipsPanelDeps, renderFlipsPanel } from './flips-panel.js';
import { renderRatesPanel } from './rates-panel.js';

/** What the Flips dialog needs: the list's callbacks, the alert's bell and the chains */
export interface FlipsDialogDeps extends FlipsPanelDeps {
    /** The flip alert's switch (ADR-044) */
    readonly alert: FlipAlertDeps;
    /** The Chains tab's callbacks (ADR-047); without them the dialog has no tabs */
    readonly chains?: ChainsPanelDeps;
}

/** The Flips dialog's tabs; the first shows on opening */
const FLIPS_TABS = [
    { id: 'flips', label: 'Round trips', title: 'Buy at one shop, sell to another for profit' },
    { id: 'chains', label: 'Chains', title: 'Trade step by step from what you have to more' },
] as const;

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
 * the list shows even without any rate. With chains, the header holds two
 * tabs, Round trips and Chains (ADR-047); the chains are searched the first
 * time their tab shows.
 * @param dialog - The flips dialog
 * @param deps - The flips, what their buttons do, the alert's switch and the chains
 */
export function renderFlipsDialog(dialog: HTMLDialogElement, deps: FlipsDialogDeps): void {
    const bellSlot = html`<span class="flips-alert"></span>`;
    if (!deps.chains) {
        const body = renderShell(dialog, 'flips', 'Flips', { actions: bellSlot });
        renderBell(dialog, deps.alert);
        if (body) { renderFlipsPanel(body, deps); }
        return;
    }

    const tabs = FLIPS_TABS.map((tab, index) => html`<button type="button" id="${tab.id}-tab" class="dialog-tab" role="tab" aria-selected=${String(index === 0)} aria-controls="${tab.id}-body" tabindex=${index === 0 ? '0' : '-1'} title="${tab.title}">${tab.label}</button>`);
    const panels = FLIPS_TABS.map((tab, index) => html`<div id="${tab.id}-body" class="dialog-body" role="tabpanel" aria-labelledby="${tab.id}-tab" tabindex="-1" ?hidden=${index > 0} ?autofocus=${index === 0}></div>`);
    replaceContent(dialog, html`<header class="dialog-header"><h2 id="flips-title" class="dialog-title">Flips</h2>
            <div class="dialog-tabs" role="tablist" aria-label="Kinds of trips">${tabs}</div>${bellSlot}<button type="button" class="dialog-close" aria-label="Close">${icon('close')}</button></header>
        <div class="flips-content">${panels}</div>`);
    dialog.querySelector('.dialog-close')?.addEventListener('click', () => { dialog.close(); });
    renderBell(dialog, deps.alert);

    const flipsBody = dialog.querySelector<HTMLElement>('#flips-body');
    if (flipsBody) { renderFlipsPanel(flipsBody, deps); }
    const { chains } = deps;
    const tablist = dialog.querySelector<HTMLElement>('[role="tablist"]');
    const host = dialog.querySelector<HTMLElement>('.flips-content');
    if (!tablist || !host) { return; }
    let chainsShown = false;
    wireTabs(tablist, (panel) => {
        if (panel.id !== 'chains-body' || chainsShown) { return; }
        chainsShown = true;
        renderChainsPanel(panel, chains);
    });
    // Its own chunk, shared with the cart and the help: the tabs switch at once without it
    import('./tab-swipe.js').then(({ attachTabSlide }) => { attachTabSlide({ tablist, host }); })
        .catch(() => { /* the tabs switch at once without it */ });
}

/**
 * Draw the flip alert's bell in its slot in the header
 * @param dialog - The flips dialog
 * @param alert - The alert's switch
 */
function renderBell(dialog: HTMLDialogElement, alert: FlipAlertDeps): void {
    const bell = dialog.querySelector<HTMLElement>('.flips-alert');
    if (bell) { renderFlipAlertToggle(bell, alert); }
}

/** Keys that move between the tabs (WAI-ARIA tabs pattern), to the index they lead to */
const TAB_KEYS: Readonly<Record<string, (index: number, count: number) => number>> = {
    ArrowRight: (index, count) => (index + 1) % count,
    ArrowLeft: (index, count) => (index + count - 1) % count,
    Home: () => 0,
    End: (_index, count) => count - 1,
};

/**
 * Wire the tabs: a click, the arrow keys, Home or End show a tab's panel
 * @param tablist - The tabs
 * @param onShow - Called with the panel shown
 */
function wireTabs(tablist: HTMLElement, onShow: (panel: HTMLElement) => void): void {
    const tabs = [...tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const select = (selected: HTMLButtonElement): void => {
        for (const tab of tabs) {
            const isSelected = tab === selected;
            tab.setAttribute('aria-selected', String(isSelected));
            tab.tabIndex = isSelected ? 0 : -1;
            const panelId = tab.getAttribute('aria-controls') ?? '';
            const panel = panelId ? document.querySelector<HTMLElement>(`#${CSS.escape(panelId)}`) : undefined;
            if (!panel) { continue; }
            panel.hidden = !isSelected;
            panel.autofocus = isSelected;
            if (isSelected) { onShow(panel); }
        }
    };
    for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('click', () => { select(tab); });
        tab.addEventListener('keydown', (event) => {
            const move = TAB_KEYS[event.key];
            const next = move ? tabs[move(index, tabs.length)] : undefined;
            if (!next) { return; }
            event.preventDefault();
            select(next);
            next.focus();
        });
    }
}
