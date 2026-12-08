/**
 * The bulk dialog's chip pickers (ADR-041), loaded with the dialog: the
 * shared chips (dialog-controls.css, ADR-036) as a radio group the arrow
 * keys move. The item chips wrap onto as many lines as they need. Two use it:
 *
 * - the item, when a search names several ("elytra": a plain one and one
 *   with Mending), each as the table names it with its enchantments' badge
 *   and how many results show it;
 * - when selling, the currency to get paid in, each with how many buyers
 *   pay in it, and "Any currency" last (compared at the exchange rates).
 *   This row never scrolls: collapsed, it shows the first currencies that
 *   fit in one row next to "More (n) ▾" and "Any currency"
 *   ({@link fitPayoutRow}), and More shows the rest, wrapping.
 *
 * @module bulk/bulk-chips-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { PayoutCurrency } from './bulk-sell.js';
import { pickShownPayouts } from './bulk-sell-summary.js';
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
    /** "Any currency": always the last chip of its row */
    readonly any?: boolean | undefined;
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
        <div class="dialog-chips" role="radiogroup" aria-label=${group.label} @keydown=${onKey}>
            ${chips.map((chip, index) => html`
                <button type="button" role="radio" class="dialog-chip" data-chip=${index} ?data-any=${chip.any} aria-checked=${index === selected ? 'true' : 'false'}
                    tabindex=${index === selected ? '0' : '-1'} aria-label=${chip.name} title=${chip.title ?? nothing}
                    @click=${() => { choose(index); }}>
                    <span class="dialog-chip-name">${chip.label}</span>${chip.badge ? html`<span class="dialog-chip-badge">${chip.badge}</span>` : nothing}${chip.count === undefined ? nothing : html`<span class="dialog-chip-count">${chip.count}</span>`}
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

/** The payout picker of a sale */
export interface PayoutPicker {
    /** The currencies (`findPayoutCurrencies`), most buyers first */
    readonly payouts: readonly PayoutCurrency[];
    /** Valuation name of the chosen one; undefined for any currency */
    readonly chosen: string | undefined;
    /** Currencies the collapsed row shows ({@link fitPayoutRow}) */
    readonly shown: number;
    /** More was pressed: all currencies show */
    readonly expanded: boolean;
    /** Picks a currency, or undefined for any */
    readonly choose: (payout: string | undefined) => void;
    /** Shows or hides the rest of the currencies */
    readonly toggle: () => void;
}

/**
 * The payout picker of a sale, when buyers pay in more than one currency:
 * a chip per currency shown, most buyers first, "More (n) ▾" for the rest
 * and "Any currency" last. The chips are a radio group (More is a button
 * beside it, `aria-expanded`); its element is laid out as part of the row.
 * @param picker - The currencies, the choice, what shows and what the chips do
 * @returns Template, or nothing when there is one currency or none
 */
export function payoutPickerTemplate(picker: PayoutPicker): TemplateResult | typeof nothing {
    const { payouts, chosen, expanded, choose } = picker;
    if (payouts.length < 2) { return nothing; }
    const visible = pickShownPayouts(payouts, chosen, picker.shown, expanded);
    const hidden = payouts.length - visible.length;
    const chips: readonly Chip[] = [
        ...visible.map(({ label, buyers }): Chip => ({ label, count: buyers, name: `${label}, ${counted(buyers, 'buyer')}` })),
        { label: 'Any currency', name: 'Any currency', title: 'All currencies, compared at the exchange rates (≈: an estimate)', any: true },
    ];
    const index = visible.findIndex(payout => payout.name === chosen);
    const moreLabel = `More currencies (${String(hidden)})`;
    const more = expanded
        ? html`<button type="button" class="dialog-chip bulk-chip-more" aria-expanded="true" aria-label="Fewer currencies" @click=${picker.toggle}>Fewer \u25B4</button>`
        : html`<button type="button" class="dialog-chip bulk-chip-more" aria-expanded="false" aria-label=${moreLabel} @click=${picker.toggle}>More (${hidden}) \u25BE</button>`;
    return html`
        <div class="bulk-payout">
            <span class="bulk-chips-label" aria-hidden="true">Get paid in</span>
            <div class="bulk-payout-chips" data-expanded=${expanded ? 'true' : 'false'}>
                ${chipGroupTemplate({ chips, label: 'Get paid in', selected: index === -1 ? visible.length : index, choose: (picked) => { choose(visible[picked]?.name); } })}
                ${hidden > 0 || expanded ? more : nothing}
            </div>
        </div>
    `;
}

/** Most currencies the collapsed row shows: four, three on a phone */
const PAYOUT_ROW = { MAX: 4, MAX_NARROW: 3 } as const;

/**
 * Whether the collapsed "Get paid in" row wraps: More or Any below the first chip
 * @param root - The dialog
 * @returns True when it takes more than one row
 */
function payoutRowWraps(root: ParentNode): boolean {
    const row = root.querySelector<HTMLElement>('.bulk-payout-chips[data-expanded="false"]');
    const first = row?.querySelector<HTMLElement>('.dialog-chip');
    if (!row || !first) { return false; }
    return [...row.querySelectorAll<HTMLElement>('[data-any], .bulk-chip-more')].some(chip => chip.offsetTop > first.offsetTop + 1);
}

/**
 * Draw the dialog with as many currencies in the collapsed payout row as
 * fit in one row next to More and Any (four at most, three on a phone, one
 * at least), measured in the open dialog
 * @param root - The dialog
 * @param draw - Draws the dialog with that many currencies in the row
 */
export function fitPayoutRow(root: ParentNode, draw: (shown: number) => void): void {
    let shown: number = globalThis.matchMedia('(width <= 600px)').matches ? PAYOUT_ROW.MAX_NARROW : PAYOUT_ROW.MAX;
    draw(shown);
    while (shown > 1 && payoutRowWraps(root)) {
        shown--;
        draw(shown);
    }
}
