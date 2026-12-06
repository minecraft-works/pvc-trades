/**
 * The bulk dialog's chip pickers (ADR-041), loaded with the dialog: a
 * compact row of chips, a radio group the arrow keys move. Two use it:
 *
 * - the item, when a search names several ("elytra": a plain one and one
 *   with Mending), each as the table names it with its enchantments' badge
 *   and how many results show it;
 * - when selling, the currency to get paid in, each with how many buyers
 *   pay in it, and "Any currency" last (compared at the exchange rates).
 *
 * @module bulk/bulk-chips-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { PayoutCurrency } from './bulk-sell.js';
import type { BulkVariant } from './bulk-variants.js';

/** Arrow keys of a group, and the step they make */
const KEYS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** One chip */
interface Chip {
    readonly label: string;
    /** Muted after the label, e.g. abbreviated enchantments */
    readonly badge?: string | undefined;
    /** Muted count at the end */
    readonly count?: number | undefined;
    /** What it reads as, e.g. "Elytra Mending · Unb III, 3 offers" */
    readonly name: string;
    readonly title?: string | undefined;
}

/** A row of chips to choose one from */
interface ChipGroup {
    /** The group's name, e.g. "Item" */
    readonly label: string;
    readonly chips: readonly Chip[];
    readonly selected: number;
    readonly choose: (index: number) => void;
}

const counted = (count: number, noun: string): string => `${String(count)} ${noun}${count === 1 ? '' : 's'}`;

/**
 * A radio group of chips
 * @param group - Its name, chips, the chosen one and what a choice does
 * @returns Template
 */
function chipGroupTemplate(group: ChipGroup): TemplateResult {
    const { chips, selected, choose } = group;
    const onKey = (event: KeyboardEvent): void => {
        const step = KEYS[event.key];
        const element = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
        if (step === undefined || !element) { return; }
        event.preventDefault();
        const next = (selected + step + chips.length) % chips.length;
        choose(next);
        element.querySelector<HTMLElement>(`[data-chip="${String(next)}"]`)?.focus();
    };
    return html`
        <div class="bulk-chips" role="radiogroup" aria-label=${group.label} @keydown=${onKey}>
            ${chips.map((chip, index) => html`
                <button type="button" role="radio" class="bulk-chip" data-chip=${index} aria-checked=${index === selected ? 'true' : 'false'}
                    tabindex=${index === selected ? '0' : '-1'} aria-label=${chip.name} title=${chip.title ?? nothing}
                    @click=${() => { choose(index); }}>
                    <span class="bulk-chip-name">${chip.label}</span>${chip.badge ? html`<span class="bulk-chip-badge">${chip.badge}</span>` : nothing}${chip.count === undefined ? nothing : html`<span class="bulk-chip-count">${chip.count}</span>`}
                </button>
            `)}
        </div>
    `;
}

/**
 * The item picker, when there is more than one item to choose from
 * @param variants - The items, best match first
 * @param selected - Index of the chosen one
 * @param choose - Picks an item by index
 * @returns Template, or nothing for a single item
 */
export function variantPickerTemplate(variants: readonly BulkVariant[], selected: number, choose: (index: number) => void): TemplateResult | typeof nothing {
    if (variants.length < 2) { return nothing; }
    const chips = variants.map(({ title, offers }): Chip => ({
        label: title.name,
        badge: title.enchantments,
        count: offers,
        title: title.enchantmentsTitle,
        name: `${[title.name, title.enchantments].filter(Boolean).join(' ')}, ${counted(offers, 'offer')}`,
    }));
    return chipGroupTemplate({ chips, selected, choose, label: 'Item' });
}

/**
 * The payout picker of a sale, when buyers pay in more than one currency:
 * one chip per currency, most buyers first, and "Any currency" last
 * @param payouts - The currencies (`findPayoutCurrencies`)
 * @param chosen - Valuation name of the chosen one; undefined for any currency
 * @param choose - Picks a currency, or undefined for any
 * @returns Template, or nothing when there is one currency or none
 */
export function payoutPickerTemplate(payouts: readonly PayoutCurrency[], chosen: string | undefined, choose: (payout: string | undefined) => void): TemplateResult | typeof nothing {
    if (payouts.length < 2) { return nothing; }
    const chips: readonly Chip[] = [
        ...payouts.map(({ label, buyers }): Chip => ({ label, count: buyers, name: `${label}, ${counted(buyers, 'buyer')}` })),
        { label: 'Any currency', name: 'Any currency', title: 'All currencies, compared at the exchange rates (≈: an estimate)' },
    ];
    const index = payouts.findIndex(payout => payout.name === chosen);
    return html`
        <div class="bulk-payout">
            <span class="bulk-chips-label" aria-hidden="true">Get paid in</span>
            ${chipGroupTemplate({ chips, label: 'Get paid in', selected: index === -1 ? payouts.length : index, choose: (picked) => { choose(payouts[picked]?.name); } })}
        </div>
    `;
}
