/**
 * The Map Art page's frame (ADR-049 section 10), drawn with lit: its bar
 * (back, title, filter, order, photo size, arrange, cart) over a scrolling
 * body that holds the photos (map-art-cards.ts), and the empty texts. What
 * it shows comes from the page's state (map-art-page-state.ts); what the
 * controls do from the page (map-art-page.ts).
 *
 * @module map-art/map-art-page-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { icon } from '../rendering/icons.js';
import { type CardSize, FILTERS, type PageFilter, type SegmentOption, SIZES, stepOption } from './map-art-page-state.js';
import type { MapArtSort } from './map-art-sort.js';
import { sortMenuTemplate } from './map-art-sort-menu.js';

/** The page's scrolling body, which holds the photos */
export const PAGE_BODY = '.map-art-page-body';

/** The photo size control's label */
const SIZE_LABEL = 'Photo size';

/** The filter control's label */
const FILTER_LABEL = 'Show';

/** The bar's controls, once the pictures are in */
export interface PageControls {
    readonly filter: PageFilter;
    readonly sort: MapArtSort;
    readonly chooseFilter: (filter: PageFilter) => void;
    readonly chooseSize: (size: CardSize) => void;
    readonly chooseSort: (sort: MapArtSort) => void;
    /** Arrange (a trusted player's paired browser), or nothing */
    readonly arrangeToggle: TemplateResult | typeof nothing;
    /** The arrange bar, with the groups' bar by Similar, under the body */
    readonly arrangeBar: TemplateResult;
}

/** What the frame shows and what its buttons do */
export interface PageFrame {
    readonly count: string;
    readonly cardSize: CardSize;
    readonly arranging: boolean;
    /** Back to the trades */
    readonly leave: () => void;
    readonly openCart: () => void;
    /** The filter, order, size and arrange controls, once the pictures are in */
    readonly controls?: PageControls | undefined;
}

/** A segmented control's options */
interface Segments<T extends string> {
    readonly label: string;
    readonly options: readonly SegmentOption<T>[];
    readonly current: T;
    readonly choose: (value: T) => void;
}

/**
 * A segmented control: one option chosen, the arrow keys move along
 * @param segments - Its label, options, the chosen one and how to choose another
 * @returns Template
 */
function segmentedTemplate<T extends string>(segments: Segments<T>): TemplateResult {
    const { label, options, current, choose } = segments;
    const onKey = (event: KeyboardEvent): void => {
        if (!(event.currentTarget instanceof HTMLElement)) { return; }
        // The chosen option as the control shows it now (a size changes in place)
        const radios = [...event.currentTarget.querySelectorAll('[role="radio"]')];
        const next = stepOption(options, radios.findIndex(radio => radio.getAttribute('aria-checked') === 'true'), event.key);
        if (!next) { return; }
        event.preventDefault();
        choose(next.value);
    };
    return html`<div class="dialog-segmented" role="radiogroup" aria-label=${label} @keydown=${onKey}>
        ${options.map(option => html`<button type="button" role="radio" class="dialog-segment"
            aria-checked=${option.value === current ? 'true' : 'false'} tabindex=${option.value === current ? '0' : '-1'}
            aria-label=${option.name ?? nothing} title=${option.name ?? nothing}
            @click=${() => { choose(option.value); }}>${option.label}</button>`)}
    </div>`;
}

/**
 * What the body says instead of photos
 * @param text - The message
 * @returns Template
 */
export function emptyTemplate(text: string): TemplateResult {
    return html`<p class="map-art-empty">${text}</p>`;
}

/**
 * The bar's controls
 * @param controls - What they show and do
 * @param cardSize - The photo size
 * @returns Template
 */
function controlsTemplate(controls: PageControls, cardSize: CardSize): TemplateResult {
    return html`${segmentedTemplate({ label: FILTER_LABEL, options: FILTERS, current: controls.filter, choose: controls.chooseFilter })}
        ${sortMenuTemplate(controls.sort, controls.chooseSort)}
        ${segmentedTemplate({ label: SIZE_LABEL, options: SIZES, current: cardSize, choose: controls.chooseSize })}
        ${controls.arrangeToggle}`;
}

/**
 * The page's frame: its bar and an empty scrolling body (with the arrange bar under it once the pictures are in)
 * @param frame - What it shows and does
 * @returns Template
 */
export function frameTemplate(frame: PageFrame): TemplateResult {
    const { controls } = frame;
    return html`<header class="map-art-page-bar">
            <button type="button" class="icon-button map-art-back" title="Back to the trades (Esc)" aria-label="Back to the trades" @click=${() => { frame.leave(); }}>${icon('close')}</button>
            <h1 id="map-art-page-title" class="map-art-page-title">Map Art<span class="map-art-page-count">${frame.count}</span></h1>
            ${controls ? controlsTemplate(controls, frame.cardSize) : nothing}
            <button type="button" class="icon-button map-art-cart" title="Shopping cart" aria-label="Open shopping cart" @click=${() => { frame.openCart(); }}>${icon('cart')}</button>
        </header>
        <div class="map-art-page-body" tabindex="-1" data-size=${frame.cardSize} data-arranging=${String(frame.arranging)}></div>
        ${controls ? controls.arrangeBar : nothing}`;
}

/**
 * Give the focus back to a segmented control's chosen option after drawing
 * @param page - The page's element
 * @param group - The control: the filter or the photo size
 */
export function focusChosen(page: HTMLElement, group: 'filter' | 'size'): void {
    const label = group === 'filter' ? FILTER_LABEL : SIZE_LABEL;
    page.querySelector<HTMLElement>(`[aria-label="${label}"] .dialog-segment[aria-checked="true"]`)?.focus();
}

/**
 * Show the photos at another size, in place: the photos stay as they are, and
 * so do the scroll and the drawn pictures; the size control follows
 * @param page - The page's element
 * @param size - The new size
 */
export function showCardSize(page: HTMLElement, size: CardSize): void {
    page.querySelector<HTMLElement>(PAGE_BODY)?.setAttribute('data-size', size);
    const radios = page.querySelectorAll(`:scope [aria-label="${SIZE_LABEL}"] [role="radio"]`);
    for (const [index, radio] of [...radios].entries()) {
        const chosen = SIZES[index]?.value === size;
        radio.setAttribute('aria-checked', String(chosen));
        radio.setAttribute('tabindex', chosen ? '0' : '-1');
    }
    focusChosen(page, 'size');
}
