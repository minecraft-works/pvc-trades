/**
 * Exchange Rates Dialog Module
 *
 * Rates tab: key currency pairs as tiles (the more valuable item
 * first), other currencies found in the market as plain lines, and a
 * converter for any two currencies. Each rate shows both sides of the
 * market at once: Buy is what an item costs at a shop, Sell is what a shop
 * pays for it. Rates come from the currency graph (ADR-019), so Sell never
 * exceeds Buy. The Flips tab lists profitable round trips between shops, the
 * Chains tab longer sequences of trades from what the player has (ADR-045).
 *
 * @module dialogs/matrix-dialog
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { DIALOG_IDS, SELECTORS } from '../constants.js';
import { currencyDisplayName, formatAmount } from '../formatting.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import type { CurrencyGraph } from '../valuation/currency-graph.js';
import { type DisplayRate, getBlockOf, presentRate } from '../valuation/rate-presentation.js';
import { type ChainsPanelDeps, renderChainsPanel } from './chains-panel.js';
import { type FlipsPanelDeps, renderFlipsPanel } from './flips-panel.js';

// ============================================================================
// Constants
// ============================================================================

/** Key currency pairs, in base units; each is shown with its more valuable item first */
const KEY_PAIRS: readonly (readonly [string, string])[] = [
    ['Netherite ingot', 'Diamond'],
    ['Diamond', 'Emerald'],
    ['Gold ingot', 'Emerald'],
    ['Emerald', 'Iron ingot'],
];

/** Core currencies other currencies are quoted in, in order of preference */
const QUOTE_CURRENCIES = ['Diamond', 'Emerald'];

const DIALOG_HEADER = html`<header class="dialog-header"><h2 id="matrix-title" class="dialog-title">Exchange Rates</h2><button id="close-matrix" type="button" class="dialog-close" aria-label="Close">${icon('close')}</button></header>`;

const ESTIMATE_NOTE = html`<p class="dialog-hint rates-note" hidden><strong>≈</strong> is an estimate: no shop trades these two directly, so the rate goes through other currencies.</p>`;

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Explain where a rate comes from
 * @param rate - Display rate
 * @returns Tooltip text, or empty for a direct market
 */
function describeSource(rate: DisplayRate): string {
    const parts: string[] = [];
    if (rate.via.length > 0) { parts.push(`No direct market: through ${rate.via.map(name => currencyDisplayName(name)).join(', ')}`); }
    if (rate.crossed) { parts.push('Shops buy for more than others sell; showing the middle rate'); }
    return parts.join('. ');
}

/**
 * What a row or tile shows about one rate
 * @param rate - Display rate, or undefined when there is no data
 * @param pair - Currencies of the rate, used when there is no data
 * @returns The item, its currency, both prices as text and whether they are estimates
 */
function describeRate(rate: DisplayRate | undefined, pair: readonly [string, string]): {
    readonly item: string;
    readonly unit: string;
    readonly buy: string;
    readonly sell: string;
    readonly estimate: boolean;
    readonly title: string;
} {
    const [item, unit] = rate ? [rate.item, rate.unit] : pair;
    const estimate = rate !== undefined && rate.via.length > 0;
    const amount = (value: number | undefined): string => {
        if (value === undefined) { return '\u2014'; }
        return `${estimate ? '≈' : ''}${formatAmount(value)}`;
    };
    return {
        estimate,
        item: currencyDisplayName(item),
        unit: currencyDisplayName(unit),
        buy: amount(rate?.buy),
        sell: amount(rate?.sell),
        title: rate ? describeSource(rate) : '',
    };
}

/**
 * A key rate as a tile: the item, what it costs, what a shop pays for it
 * @param rate - Display rate, or undefined when there is no data
 * @param pair - Currencies of the tile, used when there is no rate
 * @returns Tile template
 */
function buildRateTile(rate: DisplayRate | undefined, pair: readonly [string, string]): TemplateResult {
    const { item, unit, buy, sell, estimate, title } = describeRate(rate, pair);
    return html`<div class="rate-tile" role="group" aria-label="1 ${item} costs ${buy} ${unit}, sells for ${sell}" title=${title || nothing} ?data-estimate=${estimate}>
        <span class="rate-tile-item">${item}</span>
        <span class="rate-tile-cost"><strong>${buy}</strong> ${unit}</span>
        <span class="rate-tile-sell">Sells for ${sell}</span>
    </div>`;
}

/**
 * A rate of another currency as a plain line: the name, then cost and sell price
 * @param rate - Display rate
 * @param pair - Currencies of the line
 * @returns Line template
 */
function buildRateLine(rate: DisplayRate, pair: readonly [string, string]): TemplateResult {
    const { item, unit, buy, sell, estimate, title } = describeRate(rate, pair);
    return html`<div class="rate-line" role="group" aria-label="1 ${item} costs ${buy} ${unit}, sells for ${sell}" title=${title || nothing} ?data-estimate=${estimate}>
        <span class="rate-line-item">${item}</span>
        <span class="rate-line-price"><strong>${buy}</strong> ${unit}<span class="rate-line-sell">sells for ${sell}</span></span>
    </div>`;
}

/**
 * The key rates between the core currencies, as tiles
 * @param graph - Currency graph
 * @returns Section template
 */
function buildKeyRates(graph: CurrencyGraph): TemplateResult {
    return html`<section class="converter-section">
        <h3 class="dialog-section-title">Key rates</h3>
        <div class="rate-tiles">${KEY_PAIRS.map(pair => buildRateTile(presentRate(graph, pair[0], pair[1]), pair))}</div>
    </section>`;
}

/**
 * Rates of other currencies (coins, certificates) found in the market, as plain lines
 * @param graph - Currency graph
 * @returns Section template, or nothing when there are none
 */
function buildOtherRates(graph: CurrencyGraph): TemplateResult | typeof nothing {
    const core = new Set(KEY_PAIRS.flat().map(name => name.toLowerCase()));
    const lines: TemplateResult[] = [];
    for (const currency of graph.currencies) {
        if (core.has(currency.toLowerCase())) { continue; }
        for (const quoteCurrency of QUOTE_CURRENCIES) {
            const rate = presentRate(graph, currency, quoteCurrency);
            if (rate) {
                lines.push(buildRateLine(rate, [currency, quoteCurrency]));
                break;
            }
        }
    }
    return lines.length > 0 ? html`<section class="converter-section">
        <h3 class="dialog-section-title">Other currencies</h3>
        <div class="rate-lines">${lines}</div>
    </section>` : nothing;
}

/**
 * Currencies offered in the converter: every currency, plus its block
 * @param graph - Currency graph
 * @returns Currency names
 */
function getConverterOptions(graph: CurrencyGraph): readonly string[] {
    const options: string[] = [];
    for (const currency of graph.currencies) {
        options.push(currency);
        const block = getBlockOf(currency);
        if (block) { options.push(block.name); }
    }
    return options;
}

/**
 * Build the <option> elements for a currency select dropdown
 * @param options - All available currencies
 * @param selected - Currently selected currency
 * @returns Templates of <option> elements
 */
function buildCurrencyOptions(options: readonly string[], selected: string): TemplateResult[] {
    return options.map(name => html`<option value="${name}" ?selected=${name === selected}>${currencyDisplayName(name)}</option>`);
}

/**
 * Build the converter
 * @param options - Available currencies for the dropdowns
 * @returns Template for the converter section
 */
function buildConverter(options: readonly string[]): TemplateResult {
    const from = options.find(name => name === 'Netherite ingot') ?? options[0] ?? '';
    const to = options.find(name => name === 'Diamond block') ?? options[1] ?? '';
    return html`<section class="converter-section">
        <h3 class="dialog-section-title">Convert</h3>
        <div class="converter-custom">
            <input type="number" id="converter-from-amount" class="dialog-input converter-input"
                   inputmode="decimal" min="0" step="any" value="1" aria-label="Amount to convert">
            <select id="converter-from-select" class="dialog-input converter-select" aria-label="Convert from">${buildCurrencyOptions(options, from)}</select>
            <button type="button" id="converter-swap" class="icon-button converter-swap-btn" aria-label="Swap currencies" title="Swap currencies">\u21C4</button>
            <select id="converter-to-select" class="dialog-input converter-select" aria-label="Convert to">${buildCurrencyOptions(options, to)}</select>
            <dl class="converter-results">
                <div class="converter-result"><dt>Costs</dt><dd id="converter-buy">\u2014</dd></div>
                <div class="converter-result"><dt>Sells for</dt><dd id="converter-sell">\u2014</dd></div>
            </dl>
        </div>
    </section>`;
}

/**
 * Read the converter's amount and currencies
 * @param container - Dialog content
 * @returns Chosen amount and currencies
 */
function readConverter(container: HTMLElement): { readonly amount: number; readonly from: string; readonly to: string } {
    const from = container.querySelector<HTMLSelectElement>('#converter-from-select')?.value ?? '';
    const to = container.querySelector<HTMLSelectElement>('#converter-to-select')?.value ?? '';
    const amount = Number.parseFloat(container.querySelector<HTMLInputElement>('#converter-from-amount')?.value ?? '') || 0;
    return { amount, from, to };
}

/**
 * Update the converter results for the chosen amount and currencies
 * @param container - Dialog content
 * @param graph - Currency graph
 */
function updateConverter(container: HTMLElement, graph: CurrencyGraph): void {
    const { amount, from, to } = readConverter(container);
    const quote = graph.quote(from, to);
    const prefix = quote && quote.via.length > 0 ? '≈' : '';
    // Each result names the currency it is in, so it reads as a sentence: "16 Diamond block"
    const convert = (rate: number | undefined): string =>
        (rate === undefined ? '\u2014' : `${prefix}${formatAmount(amount * rate)} ${currencyDisplayName(to)}`);
    const buy = container.querySelector('#converter-buy');
    const sell = container.querySelector('#converter-sell');
    if (buy) { buy.textContent = convert(quote?.buy); }
    if (sell) { sell.textContent = convert(quote?.sell); }
}

/**
 * Wire the converter inputs and swap button
 * @param container - Dialog content
 * @param graph - Currency graph
 */
function wireConverter(container: HTMLElement, graph: CurrencyGraph): void {
    const update = (): void => { updateConverter(container, graph); };
    for (const id of ['#converter-from-select', '#converter-to-select', '#converter-from-amount']) {
        container.querySelector(id)?.addEventListener('input', update);
    }
    container.querySelector('#converter-swap')?.addEventListener('click', () => {
        const fromSelect = container.querySelector<HTMLSelectElement>('#converter-from-select');
        const toSelect = container.querySelector<HTMLSelectElement>('#converter-to-select');
        if (!fromSelect || !toSelect) { return; }
        const previousFrom = fromSelect.value;
        fromSelect.value = toSelect.value;
        toSelect.value = previousFrom;
        update();
    });
    update();
}

// ============================================================================
// Main Render Function
// ============================================================================

/**
 * Wire the Rates/Flips/Chains tabs: a click or the arrow keys select a tab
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
 * Show the Flips tab as a click on it would, and let it take the focus that
 * the hidden Rates panel cannot
 * @param container - Dialog content
 */
function selectFlipsTab(container: HTMLElement): void {
    container.querySelector<HTMLButtonElement>('#matrix-tab-flips')?.click();
    container.querySelector('.matrix-rates')?.removeAttribute('autofocus');
    container.querySelector('.matrix-flips')?.setAttribute('autofocus', '');
}

/** The tabs next to Rates; a tab is left out without its callbacks */
export interface MatrixPanels {
    readonly flips?: FlipsPanelDeps;
    readonly chains?: ChainsPanelDeps;
}

const TRADE_TABS = [
    { name: 'flips', label: 'Flips', title: 'Buy at one shop, sell to another for profit' },
    { name: 'chains', label: 'Chains', title: 'Trade step by step from what you have to more' },
] as const;

/**
 * Show the panel of the selected tab, rendering Flips and Chains the first
 * time they are shown
 * @param container - Dialog content
 * @param panels - Tab callbacks
 */
function wirePanels(container: HTMLElement, panels: MatrixPanels): void {
    const rendered = new Set<string>();
    const renderPanel = (tab: string, panel: HTMLElement): void => {
        if (rendered.has(tab)) { return; }
        rendered.add(tab);
        if (tab === 'flips' && panels.flips) { renderFlipsPanel(panel, panels.flips); }
        if (tab === 'chains' && panels.chains) { renderChainsPanel(panel, panels.chains); }
    };
    wireTabs(container, (tab) => {
        for (const panel of container.querySelectorAll<HTMLElement>('[role="tabpanel"]')) {
            const shown = panel.dataset['tab'] === tab;
            panel.classList.toggle('hidden', !shown);
            if (shown && tab) { renderPanel(tab, panel); }
        }
    });
}

/**
 * Render the exchange rates dialog: Rates (key rates, other currencies and
 * converter), Flips and Chains.
 *
 * @param container - Container element for the dialog content
 * @param graph - Exchange rates between currencies, or undefined if not available
 * @param getElement - Helper function to get elements by ID
 * @param panels - Flips and Chains tab callbacks; a tab is left out without them
 * @param initialTab - Tab to show first
 */
export function renderExchangeMatrix(
    container: HTMLElement,
    graph: CurrencyGraph | undefined,
    getElement: <T extends HTMLElement = HTMLElement>(id: string) => T,
    panels: MatrixPanels = {},
    initialTab: 'rates' | 'flips' = 'rates'
): void {
    const closeDialog = (): void => { getElement<HTMLDialogElement>(DIALOG_IDS.MATRIX).close(); };
    if (!graph) {
        replaceContent(container, html`${DIALOG_HEADER}<div class="dialog-body" tabindex="-1" autofocus><p class="dialog-hint">No price data available</p></div>`);
        container.querySelector(SELECTORS.CLOSE_MATRIX)?.addEventListener('click', closeDialog);
        return;
    }

    // Flips and chains do not depend on exchange rates, so the tabs stay even without any rate
    const hasRates = graph.currencies.length > 0;
    const ratesContent = hasRates
        ? html`${buildKeyRates(graph)}
            ${buildOtherRates(graph)}
            ${buildConverter(getConverterOptions(graph))}
            ${ESTIMATE_NOTE}`
        : html`<p class="dialog-hint">No exchange rates yet: too few shops trade currencies with each other.</p>`;
    const tradeTabs = TRADE_TABS.filter(tab => panels[tab.name] !== undefined);
    const tabButtons = tradeTabs.map(tab => html`<button type="button" id="matrix-tab-${tab.name}" class="dialog-tab matrix-tab" data-tab="${tab.name}" role="tab" aria-selected="false" aria-controls="matrix-${tab.name}" tabindex="-1" title="${tab.title}">${tab.label}</button>`);
    const tabPanels = tradeTabs.map(tab => html`<div id="matrix-${tab.name}" class="dialog-body matrix-${tab.name} hidden" data-tab="${tab.name}" role="tabpanel" aria-labelledby="matrix-tab-${tab.name}" tabindex="-1"></div>`);
    replaceContent(container, html`${DIALOG_HEADER}
        <div class="dialog-tabs matrix-tabs" role="tablist" aria-label="Exchange rates view">
            <button type="button" id="matrix-tab-rates" class="dialog-tab matrix-tab" data-tab="rates" role="tab" aria-selected="true" aria-controls="matrix-rates">Rates</button>
            ${tabButtons}
        </div>
        <div id="matrix-rates" class="dialog-body matrix-rates" data-tab="rates" role="tabpanel" aria-labelledby="matrix-tab-rates" tabindex="-1" autofocus>
            ${ratesContent}
        </div>
        ${tabPanels}`);

    if (hasRates) {
        wireConverter(container, graph);
        // The note only matters when a rate in the tables is an estimate
        const note = container.querySelector<HTMLElement>('.rates-note');
        if (note) { note.hidden = !container.querySelector('[data-estimate]'); }
    }

    wirePanels(container, panels);
    if (initialTab === 'flips') { selectFlipsTab(container); }

    container.querySelector(SELECTORS.CLOSE_MATRIX)?.addEventListener('click', closeDialog);
}
