/**
 * Brings a saved map art photo into view on the Map Art page, clear of the
 * sticky header, gallery bar, group divider and Arrange bar, highlights it
 * briefly and gives it focus without triggering a browser scroll jump.
 *
 * @module map-art/map-art-reveal-view
 */

import { giveFocusBack } from '../rendering/focus-back.js';
import { scrollDeltaToReveal, type VerticalBand } from './map-art-reveal.js';

/** Highlights a photo just saved in Arrange for a moment */
const SAVED = 'map-art-photo--saved';

/**
 * The vertical band between the sticky top bars (including a sticky group
 * divider above the card) and the bottom Arrange bar
 * @param page - The Map Art page element
 * @param card - The photo's list item
 * @returns Clear viewport bounds in px
 */
function clearBand(page: HTMLElement, card: HTMLElement): VerticalBand {
    const headerBottom = document.querySelector('body > header')?.getBoundingClientRect().bottom ?? 0;
    const pageBarBottom = page.querySelector('.map-art-page-bar')?.getBoundingClientRect().bottom ?? 0;
    const baseTop = Math.max(0, headerBottom, pageBarBottom);
    const dividerRect = card.closest('.map-art-group')?.querySelector<HTMLElement>('.map-art-group-divider')?.getBoundingClientRect();
    const top = dividerRect && dividerRect.bottom > baseTop && dividerRect.top <= baseTop + 4 ? dividerRect.bottom : baseTop;
    const arrangeBar = page.querySelector<HTMLElement>('.map-art-arrange-bar');
    const bottom = arrangeBar && !arrangeBar.hidden ? arrangeBar.getBoundingClientRect().top : globalThis.innerHeight;
    return { top, bottom };
}

/**
 * Bring the saved photo into the clear band (without moving if it is already
 * completely inside it), highlight it briefly and focus its open button
 * @param page - The Map Art page element
 * @param hash - The listed photo's hash or piece key
 */
export function revealSavedPhoto(page: HTMLElement, hash: string): void {
    const card = page.querySelector<HTMLElement>(`.map-art-photo[data-hash="${CSS.escape(hash)}"]`);
    if (!card) { return; }
    const delta = scrollDeltaToReveal(card.getBoundingClientRect(), clearBand(page, card));
    if (delta !== 0) { globalThis.scrollTo({ top: Math.max(0, globalThis.scrollY + delta), behavior: 'instant' }); }
    card.classList.remove(SAVED);
    requestAnimationFrame(() => { card.classList.add(SAVED); });
    const open = card.querySelector<HTMLElement>('.map-art-photo-open');
    if (open) { giveFocusBack(open, { preventScroll: true }); }
}
