/**
 * Body of the exchange rates dialog (ADR-019): the list is the calculator.
 * "[1] [Diamond ▾] is worth", Buying or Selling, and under it every other
 * currency with what that amount is worth in it, one number per row, the
 * server's own currencies under a divider. Tapping a row makes it the source;
 * the amount stays. The semantics are in valuation/rate-calculator.ts.
 *
 * @module dialogs/rates-panel
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { currencyDisplayName } from '../formatting.js';
import { renderTemplate } from '../rendering/render.js';
import { getValuationSettings } from '../stores/valuation-settings.js';
import { type CurrencyGraph, getCoreCurrencies } from '../valuation/currency-graph.js';
import {
    calculateEquivalents, describeAnswer, describeEquivalent, type Equivalent, formatEquivalent,
    formatRate, listRateCurrencies, pickSource, type RateQuestion, type RateSide,
} from '../valuation/rate-calculator.js';

/** The two sides, as the segmented control shows them */
const SIDES: readonly { readonly side: RateSide; readonly label: string; readonly hint: string }[] = [
    { side: 'buy', label: 'Buying', hint: 'what shops ask' },
    { side: 'sell', label: 'Selling', hint: 'what shops pay' },
];

/** Arrow keys of the segmented control, and the step they make */
const SIDE_KEYS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** Quiet time before the live region reads the new answer */
const ANNOUNCE_DELAY_MS = 600;

/** The last question asked, kept while the page is open */
let lastQuestion: RateQuestion | undefined;

/** What the panel needs to render */
interface PanelContext {
    readonly lists: { readonly currencies: readonly string[]; readonly core: readonly string[] };
    /** Change the question */
    readonly ask: (change: Partial<RateQuestion>) => void;
    /** Make a row's currency the source, and go back up to the question */
    readonly pick: (currency: string) => void;
}

/**
 * Read the amount field: a positive number, else 1 (its placeholder)
 * @param event - Input event of the amount field
 * @returns Amount
 */
function readAmount(event: Event): number {
    const value = event.currentTarget instanceof HTMLInputElement ? Number.parseFloat(event.currentTarget.value) : Number.NaN;
    return Number.isFinite(value) && value > 0 ? value : 1;
}

/**
 * The question as a sentence: "[1] [Diamond ▾] is worth"
 * @param context - Currencies and what a change does
 * @param question - Current question
 * @returns Template
 */
function questionTemplate(context: PanelContext, question: RateQuestion): TemplateResult {
    const onSource = (event: Event): void => {
        if (event.currentTarget instanceof HTMLSelectElement) { context.ask({ source: event.currentTarget.value }); }
    };
    return html`<div class="calc-question">
        <input type="number" id="rates-amount" class="dialog-input calc-amount" inputmode="decimal" min="0" step="any"
               placeholder="1" value=${String(question.amount)} aria-label="Amount"
               @focus=${(event: Event) => { if (event.currentTarget instanceof HTMLInputElement) { event.currentTarget.select(); } }}
               @input=${(event: Event) => { context.ask({ amount: readAmount(event) }); }}>
        <select id="rates-source" class="dialog-input calc-source" aria-label="Currency" @input=${onSource}>
            ${context.lists.currencies.map(name => html`<option value=${name} .selected=${name === question.source}>${currencyDisplayName(name)}</option>`)}
        </select>
        <span class="calc-worth">is worth</span>
    </div>`;
}

/**
 * Move the side with the arrow keys, as a radio group does, and focus the new choice
 * @param event - Key event on a side's button
 * @param ask - Changes the question
 */
function onSideKey(event: KeyboardEvent, ask: PanelContext['ask']): void {
    const step = SIDE_KEYS[event.key];
    const group = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    const current = SIDES.findIndex(({ side }) => event.target instanceof HTMLElement && event.target.dataset['side'] === side);
    if (step === undefined || !group || current === -1) { return; }
    event.preventDefault();
    const next = SIDES[(current + step + SIDES.length) % SIDES.length];
    if (!next) { return; }
    ask({ side: next.side });
    group.querySelector<HTMLElement>(`[data-side="${next.side}"]`)?.focus();
}

/**
 * Buying · Selling, and what the chosen one means: "what shops ask for 1 Diamond"
 * @param context - What a change does
 * @param question - Current question
 * @returns Template
 */
function sidesTemplate(context: PanelContext, question: RateQuestion): TemplateResult {
    const hint = SIDES.find(({ side }) => side === question.side)?.hint ?? '';
    return html`<div class="calc-sides">
        <div class="dialog-segmented" role="radiogroup" aria-label="Prices" aria-describedby="rates-side-hint"
             @keydown=${(event: KeyboardEvent) => { onSideKey(event, context.ask); }}>
            ${SIDES.map(({ side, label }) => html`<button type="button" role="radio" class="dialog-segment" data-side=${side}
                aria-checked=${side === question.side ? 'true' : 'false'} tabindex=${side === question.side ? '0' : '-1'}
                @click=${() => { context.ask({ side }); }}>${label}</button>`)}
        </div>
        <span id="rates-side-hint" class="calc-hint">${hint} for ${formatRate(question.amount)} ${currencyDisplayName(question.source)}</span>
    </div>`;
}

/**
 * A currency's row: its name, and what the amount is worth in it as the
 * figure ("1 per 72 Diamond" the other way round), on one line whichever way
 * it reads, so typing an amount never changes the rows' height; tapping it
 * makes it the source
 * @param context - What a tap does
 * @param row - Row
 * @param question - Current question
 * @returns Template
 */
function rowTemplate(context: PanelContext, row: Equivalent, question: RateQuestion): TemplateResult {
    const name = currencyDisplayName(row.currency);
    const shown = formatEquivalent(row.value, question.amount);
    const words = shown.kind === 'ratio' ? describeEquivalent(row, question) : '';
    const title = [words, row.explanation].filter(Boolean).join('. ');
    return html`<li><button type="button" class="dialog-row calc-row" data-currency=${row.currency} data-kind=${shown.kind}
            ?data-estimate=${row.estimate} title=${`Show what ${formatRate(question.amount)} ${name} is worth`}
            @click=${() => { context.pick(row.currency); }}>
        <span class="dialog-row-main"><span class="dialog-row-title calc-name">${name}</span></span>
        <span class="dialog-row-figures calc-value" title=${title === '' ? nothing : title}><span class="dialog-row-figure">${row.estimate ? '≈' : ''}${shown.text}${shown.kind === 'ratio'
            ? html` <span class="calc-unit">${currencyDisplayName(question.source)}</span>` : nothing}</span></span>
    </button></li>`;
}

/**
 * Render the exchange rates into the dialog's body; the controls and the rows
 * render it again when they change
 * @param panel - The exchange rates dialog's body
 * @param graph - Currency graph with at least one currency
 */
export function renderRatesPanel(panel: HTMLElement, graph: CurrencyGraph): void {
    const settings = getValuationSettings();
    const lists = {
        currencies: listRateCurrencies(graph, settings.coreBlocks, settings.blockConversions),
        core: getCoreCurrencies(settings),
        blockConversions: settings.blockConversions,
    };
    let question: RateQuestion = { source: pickSource(lists.currencies, lastQuestion?.source), amount: lastQuestion?.amount ?? 1, side: lastQuestion?.side ?? 'buy' };
    let timer: ReturnType<typeof setTimeout> | undefined;

    const announce = (rows: readonly Equivalent[]): void => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            const region = panel.querySelector('#rates-announce');
            if (region) { region.textContent = describeAnswer(question, rows); }
        }, ANNOUNCE_DELAY_MS);
    };

    const update = (): readonly Equivalent[] => {
        const rows = calculateEquivalents(graph, question, lists);
        renderTemplate(html`${questionTemplate(context, question)}${sidesTemplate(context, question)}
            <ul class="dialog-rows calc-rows" aria-label="What it is worth">${rows.core.map(row => rowTemplate(context, row, question))}</ul>
            ${rows.other.length > 0 ? html`<ul class="dialog-rows calc-rows calc-other" aria-label="Server currencies">${rows.other.map(row => rowTemplate(context, row, question))}</ul>` : nothing}
            <p id="rates-announce" class="visually-hidden" aria-live="polite"></p>`, panel);
        return [...rows.core, ...rows.other];
    };

    const context: PanelContext = {
        lists,
        ask: (change) => {
            question = { ...question, ...change };
            lastQuestion = question;
            announce(update());
        },
        pick: (currency) => {
            context.ask({ source: currency });
            panel.scrollTo({ top: 0 });
            panel.querySelector<HTMLElement>('#rates-source')?.focus({ preventScroll: true });
        },
    };
    update();
}
