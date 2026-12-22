/**
 * A segmented control (a row of options, one chosen) for a view's bar
 * (ADR-058): the same look (the dialogs' `.dialog-segmented`) and keys in
 * every view. The arrow keys move along, round from the ends, past options
 * that can't be chosen now; such an option says why in its tooltip.
 *
 * @module rendering/segmented-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { type SegmentOption, stepOption } from '../views/gallery-filter.js';

/** A segmented control's options */
export interface Segments<T extends string> {
    /** Its name for screen readers */
    readonly label: string;
    readonly options: readonly SegmentOption<T>[];
    readonly current: T;
    readonly choose: (value: T) => void;
    /** Options that can't be chosen now, with why */
    readonly off?: ReadonlyMap<T, string> | undefined;
}

/**
 * An option's count, after its label: not for one that can't be chosen now
 * @param option - The option
 * @param isOff - Whether it can't be chosen now
 * @returns Template, or nothing
 */
function countTemplate<T extends string>(option: SegmentOption<T>, isOff: boolean): TemplateResult | typeof nothing {
    return option.count === undefined || isOff ? nothing : html`<span class="dialog-segment-count">${option.count}</span>`;
}

/**
 * An option's label: with a short one, both, the stylesheet showing the short one on a phone
 * @param option - The option
 * @returns Template, or its label as text
 */
function labelTemplate<T extends string>(option: SegmentOption<T>): TemplateResult | string {
    if (option.short === undefined) { return option.label; }
    return html`<span class="dialog-segment-label">${option.label}</span><span class="dialog-segment-short">${option.short}</span>`;
}

/**
 * A segmented control: one option chosen, the arrow keys move along
 * @param segments - Its label, options, the chosen one and how to choose another
 * @returns Template
 */
export function segmentedTemplate<T extends string>(segments: Segments<T>): TemplateResult {
    const { label, options, current, choose, off } = segments;
    const onKey = (event: KeyboardEvent): void => {
        const group = event.currentTarget;
        if (!(group instanceof HTMLElement)) { return; }
        // The chosen option as the control shows it now (a size changes in place)
        const radios = [...group.querySelectorAll('[role="radio"]')];
        const next = stepOption(options, radios.findIndex(radio => radio.getAttribute('aria-checked') === 'true'), event);
        if (!next || off?.has(next.value)) { return; }
        event.preventDefault();
        choose(next.value);
        // The focus goes with the choice, as in any radio group; the view draws the control again in place
        group.querySelectorAll<HTMLElement>('[role="radio"]')[options.indexOf(next)]?.focus();
    };
    return html`<div class="dialog-segmented" role="radiogroup" aria-label=${label} @keydown=${onKey}>
        ${options.map(option => html`<button type="button" role="radio" class="dialog-segment"
            aria-checked=${option.value === current ? 'true' : 'false'} tabindex=${option.value === current ? '0' : '-1'}
            ?disabled=${off?.has(option.value) === true}
            aria-label=${option.label.length <= 1 ? option.name ?? nothing : nothing}
            title=${off?.get(option.value) ?? option.name ?? nothing}
            @click=${() => { choose(option.value); }}>${labelTemplate(option)}${countTemplate(option, off?.has(option.value) === true)}</button>`)}
    </div>`;
}
