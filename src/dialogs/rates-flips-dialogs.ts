/**
 * The Exchange rates and Opportunities dialogs, each opened from its own
 * header button: the shared dialog shell (ADR-036) around the Rates panel
 * (rates-panel.ts: what an amount of one currency is worth in every other),
 * or three tabs: the bargains (bargains-panel.ts, ADR-059), the round trips
 * (flips-panel.ts) and the trade chains (chains-panel.ts, ADR-047).
 *
 * @module dialogs/rates-flips-dialogs
 */

import { html, nothing } from 'lit-html';

import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import type { CurrencyGraph } from '../valuation/currency-graph.js';
import { type BargainsPanelDeps, renderBargainsPanel } from './bargains-panel.js';
import { type ChainsPanelDeps, renderChainsPanel } from './chains-panel.js';
import { type FlipAlertDeps, renderFlipAlertToggle } from './flip-alert-toggle.js';
import { type FlipsPanelDeps, renderFlipsPanel } from './flips-panel.js';
import { renderRatesPanel } from './rates-panel.js';

/** The Opportunities dialog's tabs; the first shows on opening unless another is asked for */
const OPPORTUNITY_TABS = [
    { id: 'bargains', label: 'Bargains', title: 'Expensive items and currencies far below what others ask' },
    { id: 'flips', label: 'Round trips', title: 'Buy at one shop, sell to another for profit' },
    { id: 'chains', label: 'Chains', title: 'Trade step by step from what you have to more' },
] as const;

/** A tab of the Opportunities dialog */
export type OpportunityTab = typeof OPPORTUNITY_TABS[number]['id'];

/** What the Opportunities dialog needs: each tab's callbacks and the flip alert's bell */
export interface OpportunitiesDialogDeps extends FlipsPanelDeps {
    /** The flip alert's switch (ADR-044) */
    readonly alert: FlipAlertDeps;
    /** The Bargains tab's callbacks (ADR-059) */
    readonly bargains: BargainsPanelDeps;
    /** The Chains tab's callbacks (ADR-047) */
    readonly chains: ChainsPanelDeps;
    /** The tab shown on opening (default Bargains) */
    readonly tab?: OpportunityTab | undefined;
}

/** What a dialog's shell shows besides its title */
interface ShellOptions {
    /** Note shown in the body instead of content */
    readonly hint?: string | undefined;
}

/**
 * Fill a dialog with its header and a body that takes the focus on opening
 * @param dialog - The dialog; its title's ID is `<name>-title`, as index.html labels it
 * @param name - Short name: "rates" or "flips"
 * @param title - Heading
 * @param options - Hint
 * @returns The body, to fill
 */
function renderShell(dialog: HTMLDialogElement, name: string, title: string, options: ShellOptions = {}): HTMLElement | undefined {
    const { hint } = options;
    const note = hint === undefined ? nothing : html`<p class="dialog-hint">${hint}</p>`;
    replaceContent(dialog, html`<header class="dialog-header"><h2 id="${name}-title" class="dialog-title">${title}</h2><button type="button" class="dialog-close" aria-label="Close">${icon('close')}</button></header>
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

/** The Opportunities dialog as built on its first opening and kept, as the help and the cart are */
interface OpportunitiesShell {
    /** Gives the panels this opening's callbacks */
    readonly setDeps: (deps: OpportunitiesDialogDeps) => void;
    /** Panels drawn with an earlier opening's data: drawn again, in place, when they show */
    readonly stale: Set<string>;
    /** Shows a tab's panel */
    readonly select: (tab: OpportunityTab) => void;
    /** The tab shown */
    readonly current: () => OpportunityTab;
}

/** Each Opportunities dialog's shell */
const shells = new WeakMap<HTMLDialogElement, OpportunitiesShell>();

/**
 * Build the Opportunities dialog's frame once: its header with the tabs and
 * an empty panel per tab, wired to draw a panel as it shows
 * @param dialog - The Opportunities dialog
 * @param deps - The first opening's callbacks
 * @returns Its shell
 */
function buildShell(dialog: HTMLDialogElement, deps: OpportunitiesDialogDeps): OpportunitiesShell | undefined {
    const first = deps.tab ?? 'bargains';
    const bellSlot = html`<span class="flips-alert"></span>`;
    const tabs = OPPORTUNITY_TABS.map(tab => html`<button type="button" id="${tab.id}-tab" class="dialog-tab" role="tab" aria-selected=${String(tab.id === first)} aria-controls="${tab.id}-body" tabindex=${tab.id === first ? '0' : '-1'} title="${tab.title}">${tab.label}</button>`);
    const panels = OPPORTUNITY_TABS.map(tab => html`<div id="${tab.id}-body" class="dialog-body" role="tabpanel" aria-labelledby="${tab.id}-tab" tabindex="-1" ?hidden=${tab.id !== first} ?autofocus=${tab.id === first}></div>`);
    replaceContent(dialog, html`<header class="dialog-header"><h2 id="flips-title" class="dialog-title">Opportunities</h2>
            <div class="dialog-tabs" role="tablist" aria-label="Kinds of opportunities">${tabs}</div>${bellSlot}<button type="button" class="dialog-close" aria-label="Close">${icon('close')}</button></header>
        <div class="flips-content">${panels}</div>`);
    dialog.querySelector('.dialog-close')?.addEventListener('click', () => { dialog.close(); });
    const tablist = dialog.querySelector<HTMLElement>('[role="tablist"]');
    const host = dialog.querySelector<HTMLElement>('.flips-content');
    if (!tablist || !host) { return undefined; }

    const renderers: Readonly<Record<string, (panel: HTMLElement, from: OpportunitiesDialogDeps) => void>> = {
        'bargains-body': (panel, from) => { renderBargainsPanel(panel, from.bargains); },
        'flips-body': (panel, from) => { renderFlipsPanel(panel, from); },
        'chains-body': (panel, from) => { renderChainsPanel(panel, from.chains); },
    };
    const stale = new Set<string>(OPPORTUNITY_TABS.map(tab => `${tab.id}-body`));
    let latest = deps;
    const select = wireTabs(tablist, (panel) => {
        if (stale.delete(panel.id)) { renderers[panel.id]?.(panel, latest); }
    });
    // Its own chunk, shared with the cart and the help: the tabs switch at once without it
    import('./tab-swipe.js').then(({ attachTabSlide }) => { attachTabSlide({ tablist, host }); })
        .catch(() => { /* the tabs switch at once without it */ });
    return {
        stale,
        select,
        setDeps: (next) => { latest = next; },
        current: () => OPPORTUNITY_TABS.find(tab => tablist.querySelector(`#${tab.id}-tab`)?.getAttribute('aria-selected') === 'true')?.id ?? first,
    };
}

/**
 * Render the Opportunities dialog: three tabs, Bargains, Round trips and
 * Chains, each drawn when it shows (the chains are searched then), with the
 * flip alert's bell in the header. None depends on the exchange rates'
 * quotes, so they show even without any rate. Its frame is built on the
 * first opening and kept, as the help's and the cart's: it opens again on
 * the tab it was left on (unless another is asked for), each panel where it
 * was scrolled, its cards drawn again in place with the data now
 * @param dialog - The Opportunities dialog
 * @param deps - Each tab's callbacks, the alert's switch and the tab to show, if one is asked for
 */
export function renderOpportunitiesDialog(dialog: HTMLDialogElement, deps: OpportunitiesDialogDeps): void {
    const known = shells.get(dialog);
    const shell = known ?? buildShell(dialog, deps);
    if (!shell) { return; }
    shells.set(dialog, shell);
    shell.setDeps(deps);
    renderBell(dialog, deps.alert);
    for (const tab of OPPORTUNITY_TABS) { shell.stale.add(`${tab.id}-body`); }
    shell.select(deps.tab ?? shell.current());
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
 * @returns Shows the panel of a tab, by the tab's id
 */
function wireTabs(tablist: HTMLElement, onShow: (panel: HTMLElement) => void): (tabId: string) => void {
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
    return (tabId) => {
        const tab = tabs.find(candidate => candidate.id === `${tabId}-tab`);
        if (tab) { select(tab); }
    };
}
