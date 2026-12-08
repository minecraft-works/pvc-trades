/**
 * The bulk dialog's amount controls (ADR-041): the shared stepper (− field +)
 * and the unit as the shared segmented control (a radio group: arrow keys
 * move the choice), both from dialog-controls.css (ADR-036). Loaded with the dialog.
 *
 * @module bulk/bulk-amount-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { icon } from '../rendering/icons.js';
import { type AmountUnit, type AmountUnitOption, MAX_BULK_AMOUNT, parseBulkAmount, stepBulkAmount } from './bulk-item.js';

/** The amount as typed and its unit, changed by the controls */
export interface AmountInput {
    amount: string;
    unit: AmountUnit;
}

/** Arrow keys of the unit group, and the step they make */
const UNIT_KEYS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/**
 * Move the unit with the arrow keys, as a radio group does, and focus the new choice
 * @param event - Key event on a unit button
 * @param units - The units shown
 * @param choose - Picks a unit
 */
function onUnitKey(event: KeyboardEvent, units: readonly AmountUnitOption[], choose: (unit: AmountUnit) => void): void {
    const step = UNIT_KEYS[event.key];
    const group = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    const current = units.findIndex(option => option.unit === (event.target instanceof HTMLElement ? event.target.dataset['unit'] : undefined));
    if (step === undefined || !group || current === -1) { return; }
    event.preventDefault();
    const next = units[(current + step + units.length) % units.length];
    if (!next) { return; }
    choose(next.unit);
    group.querySelector<HTMLElement>(`[data-unit="${next.unit}"]`)?.focus();
}

/** What the amount controls show and do */
export interface AmountOptions {
    /** The units that make sense for the item (`getAmountUnits`) */
    readonly units: readonly AmountUnitOption[];
    /** The field takes the focus when the dialog opens */
    readonly autofocus: boolean;
    /** Plans again after a change */
    readonly update: () => void;
}

/**
 * The amount field with its − and + buttons, the unit choice and, for a
 * unit other than items, what it comes to in items
 * @param input - The amount and unit, changed by the controls
 * @param options - Units, focus and what a change does
 * @returns Template
 */
export function amountTemplate(input: AmountInput, options: AmountOptions): TemplateResult {
    const { units, update } = options;
    const amount = parseBulkAmount(input.amount);
    const step = (delta: number) => (): void => {
        input.amount = String(stepBulkAmount(input.amount, delta));
        update();
    };
    const onInput = (event: Event): void => {
        if (!(event.currentTarget instanceof HTMLInputElement)) { return; }
        const field = event.currentTarget;
        const digits = field.value.replaceAll(/\D/g, '');
        // Past the maximum the field keeps the maximum rather than a number it won't plan
        input.amount = digits === '' ? '' : String(parseBulkAmount(digits));
        if (field.value !== input.amount) { field.value = input.amount; }
        update();
    };
    const onChange = (): void => {
        if (parseBulkAmount(input.amount) === 0) {
            input.amount = '1';
            update();
        }
    };
    const choose = (unit: AmountUnit): void => {
        input.unit = unit;
        update();
    };
    const unit = units.find(option => option.unit === input.unit);
    const equivalent = unit && unit.items > 1 && amount > 0 ? `= ${(amount * unit.items).toLocaleString('en-US')} items` : undefined;
    return html`
        <div class="bulk-amount-row">
            <div class="dialog-stepper" role="group" aria-label="Amount">
                <button type="button" class="dialog-stepper-button" aria-label="Fewer" title="Fewer" ?disabled=${amount <= 1} @click=${step(-1)}>${icon('minus')}</button>
                <input id="bulk-amount" class="dialog-stepper-value bulk-amount" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off"
                    maxlength=${String(MAX_BULK_AMOUNT).length} aria-label="Amount" ?autofocus=${options.autofocus} .value=${input.amount} @input=${onInput} @change=${onChange}>
                <button type="button" class="dialog-stepper-button" aria-label="More" title="More" ?disabled=${amount >= MAX_BULK_AMOUNT} @click=${step(1)}>${icon('plus')}</button>
            </div>
            <div class="dialog-segmented bulk-units" role="radiogroup" aria-label="Unit" @keydown=${(event: KeyboardEvent) => { onUnitKey(event, units, choose); }}>
                ${units.map(option => html`
                    <button type="button" role="radio" class="dialog-segment" data-unit=${option.unit} aria-checked=${option.unit === input.unit ? 'true' : 'false'}
                        tabindex=${option.unit === input.unit ? '0' : '-1'} title=${option.items > 1 ? `${option.items} items each` : nothing}
                        @click=${() => { choose(option.unit); }}>${option.label}</button>
                `)}
            </div>
        </div>
        <p class="dialog-hint bulk-equivalent">${equivalent ?? nothing}</p>
    `;
}
