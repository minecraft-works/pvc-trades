/**
 * The Map Art view's frame (ADR-049 section 10, ADR-058), drawn with lit: its
 * bar (filter, count, order, photo size, arrange) over the body that holds
 * the photos (map-art-cards.ts), and the empty texts. Its tab names it and
 * the header keeps the cart. What it shows comes from the page's state
 * (map-art-page-state.ts); what the controls do from the page (map-art-page.ts).
 *
 * @module map-art/map-art-page-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { segmentedTemplate } from '../rendering/segmented-view.js';
import { SHOW_OPTIONS, type ViewShow } from '../views/gallery-filter.js';
import { type CardSize, SIZES } from './map-art-page-state.js';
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
    readonly filter: ViewShow;
    /** How many each choice of the filter shows */
    readonly counts: Readonly<Record<ViewShow, number>>;
    readonly sort: MapArtSort;
    readonly chooseFilter: (filter: ViewShow) => void;
    readonly chooseSize: (size: CardSize) => void;
    readonly chooseSort: (sort: MapArtSort) => void;
    /** Arrange (a trusted player's paired browser), or nothing */
    readonly arrangeToggle: TemplateResult | typeof nothing;
    /** The arrange bar, with the groups' bar by Similar, under the body */
    readonly arrangeBar: TemplateResult;
}

/** What the frame shows */
export interface PageFrame {
    readonly cardSize: CardSize;
    readonly arranging: boolean;
    /** The filter, order, size and arrange controls, once the pictures are in */
    readonly controls?: PageControls | undefined;
    /** Why "Also unsold" can't be chosen now (a part of the search only shops answer), if it can't */
    readonly unsoldOff?: string | undefined;
}

/**
 * What the body says instead of photos
 * @param text - The message
 * @returns Template
 */
export function emptyTemplate(text: string): TemplateResult {
    return html`<p class="map-art-empty">${text}</p>`;
}

/** The placeholder photos' shapes while the pictures load: a few rows of mixed widths, like a gallery's */
const LOADING_SHAPES = [1, 1, 2, 1, 1, 1, 1.5, 1, 2, 1, 1, 1, 1, 3, 1, 1, 1, 2, 1, 1, 1.5, 1, 1, 1, 2, 1, 1, 1, 1, 2];

/**
 * What the body shows while the pictures load: shimmering placeholder photos where they will be
 * @returns Template
 */
export function loadingTemplate(): TemplateResult {
    return html`<div class="map-art-loading" role="status" aria-busy="true">
        <span class="visually-hidden">Loading map art\u2026</span>
        <ul class="map-art-photos" aria-hidden="true">
            ${LOADING_SHAPES.map(ratio => html`<li class="map-art-photo map-art-placeholder" style="--ratio: ${ratio}"></li>`)}<li class="map-art-photos-end"></li>
        </ul>
    </div>`;
}

/**
 * The bar's controls
 * @param controls - What they show and do
 * @param frame - The photo size, and whether "Also unsold" can be chosen
 * @returns Template
 */
function controlsTemplate(controls: PageControls, frame: PageFrame): TemplateResult {
    const off = frame.unsoldOff === undefined ? undefined : new Map<ViewShow, string>([['all', frame.unsoldOff]]);
    const filter = off ? 'shops' : controls.filter;
    const options = SHOW_OPTIONS.map(option => ({ count: controls.counts[option.value], ...option }));
    return html`${segmentedTemplate({ label: FILTER_LABEL, current: filter, choose: controls.chooseFilter, options, off })}
        ${sortMenuTemplate(controls.sort, controls.chooseSort)}
        ${segmentedTemplate({ label: SIZE_LABEL, options: SIZES, current: frame.cardSize, choose: controls.chooseSize })}
        ${controls.arrangeToggle}`;
}

/**
 * The view's frame: its bar and an empty body (with the arrange bar under it once the pictures are in)
 * @param frame - What it shows and does
 * @returns Template
 */
export function frameTemplate(frame: PageFrame): TemplateResult {
    const { controls } = frame;
    return html`<div class="map-art-page-bar">
            ${controls ? controlsTemplate(controls, frame) : nothing}
        </div>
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
