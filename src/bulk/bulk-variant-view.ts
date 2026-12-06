/**
 * The bulk dialog's item picker (ADR-041): when a search names several
 * items ("elytra": a plain one and one with Mending), a compact row of
 * chips at the top of the dialog, each the item as the table names it with
 * its enchantments' badge and how many results show it. A radio group:
 * arrow keys move the choice. Loaded with the dialog.
 *
 * @module bulk/bulk-variant-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { BulkVariant } from './bulk-variants.js';

/** Arrow keys of the group, and the step they make */
const KEYS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/**
 * The name a variant's chip reads as
 * @param variant - Variant
 * @returns e.g. "Elytra Mending · Unb III, 3 offers"
 */
function chipLabel(variant: BulkVariant): string {
    const enchantments = variant.title.enchantments ? ` ${variant.title.enchantments}` : '';
    return `${variant.title.name}${enchantments}, ${String(variant.offers)} ${variant.offers === 1 ? 'offer' : 'offers'}`;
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
    const onKey = (event: KeyboardEvent): void => {
        const step = KEYS[event.key];
        const group = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
        if (step === undefined || !group) { return; }
        event.preventDefault();
        const next = (selected + step + variants.length) % variants.length;
        choose(next);
        group.querySelector<HTMLElement>(`[data-variant="${String(next)}"]`)?.focus();
    };
    return html`
        <div class="bulk-variants" role="radiogroup" aria-label="Item" @keydown=${onKey}>
            ${variants.map((variant, index) => html`
                <button type="button" role="radio" class="bulk-variant" data-variant=${index} aria-checked=${index === selected ? 'true' : 'false'}
                    tabindex=${index === selected ? '0' : '-1'} aria-label=${chipLabel(variant)} title=${variant.title.enchantmentsTitle ?? nothing}
                    @click=${() => { choose(index); }}>
                    <span class="bulk-variant-name">${variant.title.name}</span>${variant.title.enchantments ? html`<span class="bulk-variant-enchants">${variant.title.enchantments}</span>` : nothing}<span class="bulk-variant-count">${variant.offers}</span>
                </button>
            `)}
        </div>
    `;
}
