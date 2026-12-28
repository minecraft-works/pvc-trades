/**
 * The Map Art view's frame (ADR-049 section 10, ADR-058), drawn with lit: its
 * bar (filter, count, photo size, arrange) over the body that holds
 * the photos (map-art-cards.ts), and the empty texts. Its tab names it and
 * the header keeps the cart. What it shows comes from the page's state
 * (map-art-page-state.ts); what the controls do from the page (map-art-page.ts).
 *
 * @module map-art/map-art-page-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { segmentedTemplate } from '../rendering/segmented-view.js';
import { SHOW_OPTIONS, type ViewShow } from '../views/gallery-filter.js';
import { type CardSize, SIZES, SORTS } from './map-art-page-state.js';
import type { ArtSort } from './map-art-sort.js';

/** The page's scrolling body, which holds the photos */
export const PAGE_BODY = '.map-art-page-body';

/** The photo size control's label */
const SIZE_LABEL = 'Photo size';

/** The sort control's label */
const SORT_LABEL = 'Sort by';

/** The filter control's label */
const FILTER_LABEL = 'Show';

/** The bar's controls, once the pictures are in */
export interface PageControls {
    readonly filter: ViewShow;
    /** How many each choice of the filter shows */
    readonly counts: Readonly<Record<ViewShow, number>>;
    readonly chooseFilter: (filter: ViewShow) => void;
    readonly chooseSort: (sort: ArtSort) => void;
    readonly chooseSize: (size: CardSize) => void;
    /** Arrange (a trusted player's paired browser), or nothing */
    readonly arrangeToggle: TemplateResult | typeof nothing;
    /** The arrange bar, with the groups' bar by Similar, under the body */
    readonly arrangeBar: TemplateResult;
}

/** What the frame shows */
export interface PageFrame {
    readonly cardSize: CardSize;
    readonly sort: ArtSort;
    readonly arranging: boolean;
    /** The filter, sort, size and arrange controls, once the pictures are in */
    readonly controls?: PageControls | undefined;
    /** Why "All" can't be chosen now (a part of the search only shops answer), if it can't */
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

/**
 * What the body says when the pictures can't be had, with a way to ask again
 * @param retry - Loads them again
 * @returns Template
 */
export function failedTemplate(retry: () => void): TemplateResult {
    return html`<div class="map-art-failed" role="alert">
        <p class="map-art-empty">Couldn't load the map art. Check your connection and try again.</p>
        <button type="button" class="dialog-button map-art-retry" @click=${retry}>Try again</button>
    </div>`;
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
            ${LOADING_SHAPES.map(ratio => html`<li class="map-art-photo map-art-placeholder view-placeholder" style="--ratio: ${ratio}"></li>`)}<li class="map-art-photos-end"></li>
        </ul>
    </div>`;
}

/**
 * The bar's controls
 * @param controls - What they show and do
 * @param frame - The photo size, and whether "All" can be chosen
 * @returns Template
 */
function controlsTemplate(controls: PageControls, frame: PageFrame): TemplateResult {
    const off = frame.unsoldOff === undefined ? undefined : new Map<ViewShow, string>([['all', frame.unsoldOff]]);
    const filter = off ? 'shops' : controls.filter;
    const options = SHOW_OPTIONS.map(option => ({ count: controls.counts[option.value], ...option }));
    return html`${segmentedTemplate({ label: FILTER_LABEL, current: filter, choose: controls.chooseFilter, options, off })}
        ${segmentedTemplate({ label: SORT_LABEL, options: SORTS, current: frame.sort, choose: controls.chooseSort })}
        ${segmentedTemplate({ label: SIZE_LABEL, options: SIZES, current: frame.cardSize, choose: controls.chooseSize })}
        ${controls.arrangeToggle}`;
}

/**
 * The view's frame: its bar, the body and the arrange bar under it once the
 * pictures are in, drawn again in place: the bar's controls stay (and keep
 * the focus), and so does the body, whose photos are drawn into it by lit
 * too (map-art-page.ts), each kept from one drawing to the next
 * @param frame - What it shows and does
 * @returns Template
 */
export function frameTemplate(frame: PageFrame): TemplateResult {
    const { controls } = frame;
    return html`<div class="map-art-page-bar gallery-bar">
            ${controls ? controlsTemplate(controls, frame) : nothing}
        </div>
        <div class="map-art-page-body" tabindex="-1" data-size=${frame.cardSize} data-arranging=${String(frame.arranging)}></div>
        ${controls ? controls.arrangeBar : nothing}`;
}