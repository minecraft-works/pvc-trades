/**
 * The Map Art page's Sort menu (ADR-049 section 10): a compact select in the
 * bar, the choice kept for next time. The orders are pure (map-art-sort.ts).
 * Lazy, with the page.
 *
 * @module map-art/map-art-sort-menu
 */

import { html, type TemplateResult } from 'lit-html';

import { MAP_ART_SORTS, type MapArtSort, parseSort } from './map-art-sort.js';

/** Where the order is kept; only this lazy page reads it, so it stays out of the initial bundle's STORAGE_KEYS */
const SORT_KEY = 'shop-trades-map-art-sort';

/**
 * The order the player chose last time
 * @returns It, newest at first
 */
export function savedSort(): MapArtSort {
    try {
        return parseSort(localStorage.getItem(SORT_KEY));
    } catch {
        return 'newest';
    }
}

/**
 * Keep the order for next time
 * @param sort - The chosen order
 */
function saveSort(sort: MapArtSort): void {
    try {
        localStorage.setItem(SORT_KEY, sort);
    } catch {
        // Private mode: it lasts this visit
    }
}

/**
 * The Sort menu
 * @param current - The order shown
 * @param choose - Shows the photos in another order
 * @returns Template
 */
export function sortMenuTemplate(current: MapArtSort, choose: (sort: MapArtSort) => void): TemplateResult {
    const change = (event: Event): void => {
        if (!(event.currentTarget instanceof HTMLSelectElement)) { return; }
        const sort = parseSort(event.currentTarget.value);
        saveSort(sort);
        choose(sort);
    };
    return html`<label class="map-art-sort"><span class="map-art-sort-label">Sort</span>
        <select class="dialog-input map-art-sort-select" aria-label="Sort the pictures" title="Sort the pictures" @change=${change}>
            ${MAP_ART_SORTS.map(({ value, label }) => html`<option value=${value} ?selected=${value === current}>${label}</option>`)}
        </select></label>`;
}
