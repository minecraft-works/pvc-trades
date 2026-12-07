/**
 * Body of the exchange rates dialog (ADR-019): one table that prices
 * every currency in the unit picked above it (Diamond by default), most
 * valuable first, the server's own currencies under the core ones; and a
 * one-line converter under it. Buy is what shops ask for 1 (you pay it),
 * Sell what shops pay for 1 (you get it); an estimate is marked ≈ and its
 * tooltip says what it goes through.
 *
 * @module dialogs/rates-panel
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import { currencyDisplayName } from '../formatting.js';
import { icon } from '../rendering/icons.js';
import { type CurrencyGraph, getCoreCurrencies } from '../valuation/currency-graph.js';
import { getBlockOf } from '../valuation/rate-presentation.js';
import { buildRateTable, describeRateSource, formatRate, getRateUnits, isEstimate, type RateRow } from '../valuation/rate-table.js';

const BUY_TITLE = 'Buy: what shops ask. You pay this much for 1';
const SELL_TITLE = 'Sell: what shops pay. You get this much for 1';

/** Arrow keys of the unit chips, and the step they make */
const UNIT_KEYS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** The unit last picked, kept while the page is open */
let chosenUnit: string | undefined;

/** What the panel shows: the table's unit and the converter's currencies */
interface RatesState {
    unit: string;
    amount: number;
    from: string;
    to: string;
}

/**
 * A rate in a cell: ≈ for an estimate, a dash without shops
 * @param value - Rate in the unit
 * @param estimate - Whether the rate goes through other currencies
 * @returns Text
 */
function rateText(value: number | undefined, estimate: boolean): string {
    return `${estimate && value !== undefined ? '≈' : ''}${formatRate(value)}`;
}

/**
 * A currency's row: its name, then Buy and Sell in the table's unit
 * @param row - Row of the rate table
 * @returns Row template
 */
function rowTemplate(row: RateRow): TemplateResult {
    const estimate = isEstimate(row);
    const source = describeRateSource(row) || nothing;
    const name = currencyDisplayName(row.currency);
    return html`<tr ?data-unit=${row.isUnit} ?data-estimate=${estimate} ?data-crossed=${row.crossed}>
        <th scope="row" class="rates-name" title=${name}>${name}</th>
        <td class="rates-num" title=${source}>${rateText(row.buy, estimate)}</td>
        <td class="rates-num" title=${source}>${rateText(row.sell, estimate)}</td>
    </tr>`;
}

/**
 * Move the unit with the arrow keys, as a radio group does, and focus the new choice
 * @param event - Key event on a unit chip
 * @param units - The units offered
 * @param choose - Picks a unit
 */
function onUnitKey(event: KeyboardEvent, units: readonly string[], choose: (unit: string) => void): void {
    const step = UNIT_KEYS[event.key];
    const group = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    const current = units.indexOf(event.target instanceof HTMLElement ? event.target.dataset['unit'] ?? '' : '');
    if (step === undefined || !group || current === -1) { return; }
    event.preventDefault();
    const next = units[(current + step + units.length) % units.length];
    if (next === undefined) { return; }
    choose(next);
    group.querySelector<HTMLElement>(`[data-unit="${next}"]`)?.focus();
}

/**
 * The unit chips: "In Diamond · Emerald · Netherite ingot"
 * @param units - Units offered
 * @param selected - Unit shown
 * @param choose - Picks a unit
 * @returns Template
 */
function unitChips(units: readonly string[], selected: string, choose: (unit: string) => void): TemplateResult {
    return html`<div class="rates-units">
        <span class="rates-units-label" id="rates-units-label">In</span>
        <div class="rates-unit-chips" role="radiogroup" aria-labelledby="rates-units-label" @keydown=${(event: KeyboardEvent) => { onUnitKey(event, units, choose); }}>
            ${units.map(unit => html`<button type="button" role="radio" class="rates-unit" data-unit=${unit}
                aria-checked=${unit === selected ? 'true' : 'false'} tabindex=${unit === selected ? '0' : '-1'}
                @click=${() => { choose(unit); }}>${currencyDisplayName(unit)}</button>`)}
        </div>
    </div>`;
}

/**
 * The table: every currency priced in one unit, the core currencies first
 * @param graph - Currency graph
 * @param unit - Unit the prices are in
 * @returns Template
 */
function rateTable(graph: CurrencyGraph, unit: string): TemplateResult {
    const table = buildRateTable(graph, unit, getCoreCurrencies());
    return html`<table class="rates-table">
        <caption class="visually-hidden">Price of 1 of each currency in ${currencyDisplayName(unit)}</caption>
        <thead><tr>
            <th scope="col" class="rates-name">Price of 1</th>
            <th scope="col" class="rates-num" title=${BUY_TITLE}>Buy</th>
            <th scope="col" class="rates-num" title=${SELL_TITLE}>Sell</th>
        </tr></thead>
        <tbody>${table.core.map(row => rowTemplate(row))}</tbody>
        ${table.other.length > 0 ? html`<tbody class="rates-other">${table.other.map(row => rowTemplate(row))}</tbody>` : nothing}
    </table>`;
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
 * A currency dropdown of the converter
 * @param options - Currencies offered
 * @param selected - Currency chosen
 * @param attributes - Its id, label and what a change does
 * @param attributes.id - Element id
 * @param attributes.label - Accessible name
 * @param attributes.onChange - Called with the new currency
 * @returns Template
 */
function currencySelect(options: readonly string[], selected: string, attributes: { readonly id: string; readonly label: string; readonly onChange: (value: string) => void }): TemplateResult {
    const onInput = (event: Event): void => {
        if (event.currentTarget instanceof HTMLSelectElement) { attributes.onChange(event.currentTarget.value); }
    };
    return html`<select id=${attributes.id} class="dialog-input converter-select" aria-label=${attributes.label} @input=${onInput}>
        ${options.map(name => html`<option value=${name} .selected=${name === selected}>${currencyDisplayName(name)}</option>`)}
    </select>`;
}

/**
 * The converter's result: "Buy 16 · Sell 8.5 Diamond block"
 * @param graph - Currency graph
 * @param state - Amount and currencies
 * @returns Template
 */
function conversionResult(graph: CurrencyGraph, state: RatesState): TemplateResult {
    const quote = graph.quote(state.from, state.to);
    const estimate = quote !== undefined && isEstimate(quote);
    const source = quote ? describeRateSource(quote) : '';
    const amount = (rate: number | undefined): string => rateText(rate === undefined ? undefined : rate * state.amount, estimate);
    return html`<p id="converter-result" class="converter-result" aria-live="polite" title=${source === '' ? nothing : source} ?data-estimate=${estimate}>
        <span class="converter-side" title=${BUY_TITLE}>Buy</span> <strong id="converter-buy">${amount(quote?.buy)}</strong>
        <span class="converter-dot" aria-hidden="true">·</span>
        <span class="converter-side" title=${SELL_TITLE}>Sell</span> <strong id="converter-sell">${amount(quote?.sell)}</strong>
        <span class="converter-unit">${currencyDisplayName(state.to)}</span>
    </p>`;
}

/**
 * The converter: amount, from, swap, to on one line, the result under it
 * @param graph - Currency graph
 * @param options - Currencies offered
 * @param state - Amount and currencies, changed by the controls
 * @param update - Renders again after a change
 * @returns Template
 */
function converter(graph: CurrencyGraph, options: readonly string[], state: RatesState, update: () => void): TemplateResult {
    const onAmount = (event: Event): void => {
        if (!(event.currentTarget instanceof HTMLInputElement)) { return; }
        state.amount = Number.parseFloat(event.currentTarget.value) || 0;
        update();
    };
    const swap = (): void => {
        const { from } = state;
        state.from = state.to;
        state.to = from;
        update();
    };
    return html`<section class="rates-converter" aria-labelledby="converter-title">
        <h3 id="converter-title" class="dialog-section-title">Convert</h3>
        <div class="converter-line">
            <input type="number" id="converter-from-amount" class="dialog-input converter-amount"
                   inputmode="decimal" min="0" step="any" value="1" aria-label="Amount to convert" @input=${onAmount}>
            ${currencySelect(options, state.from, { id: 'converter-from-select', label: 'Convert from', onChange: (value) => { state.from = value; update(); } })}
            <button type="button" id="converter-swap" class="icon-button converter-swap" aria-label="Swap currencies" title="Swap currencies" @click=${swap}>${icon('swap')}</button>
            ${currencySelect(options, state.to, { id: 'converter-to-select', label: 'Convert to', onChange: (value) => { state.to = value; update(); } })}
        </div>
        ${conversionResult(graph, state)}
    </section>`;
}

/**
 * Render the exchange rates into the dialog's body; the unit chips and the converter
 * render it again when they change
 * @param panel - The exchange rates dialog's body
 * @param graph - Currency graph with at least one currency
 */
export function renderRatesPanel(panel: HTMLElement, graph: CurrencyGraph): void {
    const units = getRateUnits(graph.currencies);
    const options = getConverterOptions(graph);
    const state: RatesState = {
        unit: chosenUnit !== undefined && units.includes(chosenUnit) ? chosenUnit : units[0] ?? '',
        amount: 1,
        from: options.includes('Netherite ingot') ? 'Netherite ingot' : options[0] ?? '',
        to: options.includes('Diamond block') ? 'Diamond block' : options[1] ?? '',
    };
    const update = (): void => {
        render(html`${unitChips(units, state.unit, choose)}${rateTable(graph, state.unit)}${converter(graph, options, state, update)}`, panel);
    };
    const choose = (unit: string): void => {
        chosenUnit = unit;
        state.unit = unit;
        update();
    };
    update();
}
