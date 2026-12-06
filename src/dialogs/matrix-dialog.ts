/**
 * Exchange Rates Dialog Module
 *
 * The frame and the Rates/Flips tabs. The Rates tab (rates-panel.ts) prices
 * every currency in one unit, with a converter; the Flips tab lists
 * profitable round trips between shops.
 *
 * @module dialogs/matrix-dialog
 */

import { html, nothing } from 'lit-html';

import { DIALOG_IDS, SELECTORS } from '../constants.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import type { CurrencyGraph } from '../valuation/currency-graph.js';
import { type FlipsPanelDeps, renderFlipsPanel } from './flips-panel.js';
import { renderRatesPanel } from './rates-panel.js';

const DIALOG_HEADER = html`<header class="dialog-header"><h2 id="matrix-title" class="dialog-title">Exchange Rates</h2><button id="close-matrix" type="button" class="dialog-close" aria-label="Close">${icon('close')}</button></header>`;

// ============================================================================
// Main Render Function
// ============================================================================

/**
 * Wire the Rates/Flips tabs: a click or the arrow keys select a tab
 * (WAI-ARIA tabs pattern)
 * @param container - Dialog content
 * @param onSelect - Called with the selected tab's name
 */
function wireTabs(container: HTMLElement, onSelect: (tab: string | undefined) => void): void {
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('.matrix-tab')];
    const select = (selected: HTMLButtonElement): void => {
        for (const tab of tabs) {
            tab.setAttribute('aria-selected', String(tab === selected));
            tab.tabIndex = tab === selected ? 0 : -1;
        }
        onSelect(selected.dataset['tab']);
    };
    for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('click', () => { select(tab); });
        tab.addEventListener('keydown', (event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') { return; }
            event.preventDefault();
            const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
            if (next) {
                select(next);
                next.focus();
            }
        });
    }
}

/**
 * Render the exchange rates dialog: Rates (every currency in one unit, and
 * the converter) and Flips.
 *
 * @param container - Container element for the dialog content
 * @param graph - Exchange rates between currencies, or undefined if not available
 * @param getElement - Helper function to get elements by ID
 * @param flips - Flips tab callbacks; the tab is left out without them
 */
export function renderExchangeMatrix(
    container: HTMLElement,
    graph: CurrencyGraph | undefined,
    getElement: <T extends HTMLElement = HTMLElement>(id: string) => T,
    flips?: FlipsPanelDeps
): void {
    const closeDialog = (): void => { getElement<HTMLDialogElement>(DIALOG_IDS.MATRIX).close(); };
    if (!graph) {
        replaceContent(container, html`${DIALOG_HEADER}<div class="dialog-body" tabindex="-1" autofocus><p class="dialog-hint">No price data available</p></div>`);
        container.querySelector(SELECTORS.CLOSE_MATRIX)?.addEventListener('click', closeDialog);
        return;
    }

    // Flips do not depend on exchange rates, so the tabs stay even without any rate
    const hasRates = graph.currencies.length > 0;
    const flipsTab = flips
        ? html`<button type="button" id="matrix-tab-flips" class="dialog-tab matrix-tab" data-tab="flips" role="tab" aria-selected="false" aria-controls="matrix-flips" tabindex="-1" title="Buy at one shop, sell to another for profit">Flips</button>`
        : nothing;
    replaceContent(container, html`${DIALOG_HEADER}
        <div class="dialog-tabs matrix-tabs" role="tablist" aria-label="Exchange rates view">
            <button type="button" id="matrix-tab-rates" class="dialog-tab matrix-tab" data-tab="rates" role="tab" aria-selected="true" aria-controls="matrix-rates">Rates</button>
            ${flipsTab}
        </div>
        <div id="matrix-rates" class="dialog-body matrix-rates" role="tabpanel" aria-labelledby="matrix-tab-rates" tabindex="-1" autofocus>
            ${hasRates ? nothing : html`<p class="dialog-hint">No exchange rates yet: too few shops trade currencies with each other.</p>`}
        </div>
        <div id="matrix-flips" class="dialog-body matrix-flips hidden" role="tabpanel" aria-labelledby="matrix-tab-flips" tabindex="-1"></div>`);

    const ratesPanel = container.querySelector<HTMLElement>('.matrix-rates');
    if (hasRates && ratesPanel) { renderRatesPanel(ratesPanel, graph); }
    const flipsPanel = container.querySelector<HTMLElement>('.matrix-flips');
    let flipsRendered = false;
    wireTabs(container, (tab) => {
        const showFlips = tab === 'flips';
        ratesPanel?.classList.toggle('hidden', showFlips);
        flipsPanel?.classList.toggle('hidden', !showFlips);
        if (showFlips && flips && flipsPanel && !flipsRendered) {
            flipsRendered = true;
            renderFlipsPanel(flipsPanel, flips);
        }
    });

    container.querySelector(SELECTORS.CLOSE_MATRIX)?.addEventListener('click', closeDialog);
}
