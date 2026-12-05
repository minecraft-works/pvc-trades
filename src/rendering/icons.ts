/**
 * Line icons drawn in the text colour, in the style of the search fields' ✕:
 * one look for the controls in dialogs instead of colour emoji.
 *
 * @module rendering/icons
 */

import { html, type TemplateResult } from 'lit-html';

import { replaceContent } from './render.js';

/** Path data of each icon, on a 16×16 grid */
const ICON_PATHS = {
    close: 'M4 4l8 8M12 4l-8 8',
    plus: 'M8 3v10M3 8h10',
    check: 'M3 8.5l3 3 7-7',
    pencil: 'M10.5 2.5l3 3-8 8h-3v-3zM9 4l3 3',
    bell: 'M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11zM6.5 14h3',
    bellOff: 'M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11zM6.5 14h3M2 2l12 12',
    link: 'M6.5 9.5l3-3M7.5 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M8.5 11.5l-1 1A2.5 2.5 0 0 1 4 9l1-1',
    cart: 'M1.5 2.5h2l1.5 7.5h7.5l1.5-5.5H4.2M6.5 13h.01M11.5 13h.01',
    pin: 'M8 14.5s4.5-4 4.5-8a4.5 4.5 0 0 0-9 0c0 4 4.5 8 4.5 8zM8 6.5h.01',
    chat: 'M2.5 3h11v7.5h-6l-3 2.5v-2.5h-2z',
    megaphone: 'M2.5 6.5h3l6-3v9l-6-3h-3zM5.5 9.5l1 3.5h2',
    book: 'M2.5 3h4a1.5 1.5 0 0 1 1.5 1.5V13a1.5 1.5 0 0 0-1.5-1.5h-4zM13.5 3h-4A1.5 1.5 0 0 0 8 4.5V13a1.5 1.5 0 0 1 1.5-1.5h4z',
    swap: 'M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13',
    trend: 'M2 12l4-4 3 3 5-6M10.5 5h3.5v3.5',
    star: 'M8 2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2l-3.6 1.9.7-4-2.9-2.8 4-.6z',
    target: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    refresh: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3',
    globe: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM2.5 8h11M8 2.5c-2 1.7-2 9.3 0 11M8 2.5c2 1.7 2 9.3 0 11',
    flame: 'M8 14c-2.5 0-4-1.7-4-4 0-2 1.5-3 2-5 1 .8 1.5 1.5 1.7 2.5C8.5 6 9 4.5 8.5 2c2.5 1.5 3.5 4 3.5 6.5 0 2.8-1.5 5.5-4 5.5z',
    store: 'M2 6l1-3h10l1 3M2 6a2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0M3.5 8.5v5h9v-5M6.5 13.5v-3h3v3',
    info: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 7.5V11M8 5.2h.01',
    arrowUpRight: 'M5 11l6-6M6 5h5v5',
} as const;

/** Name of an icon */
export type IconName = keyof typeof ICON_PATHS;

/**
 * An icon, hidden from assistive technology: its button carries the label
 * @param name - Which icon
 * @returns SVG template
 */
export function icon(name: IconName): TemplateResult {
    return html`<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="${ICON_PATHS[name]}"></path></svg>`;
}

/**
 * Draw the icons of the page's static markup: an element with `data-icon="cart"`
 * gets the cart icon, so index.html does not repeat the path data
 * @param root - Where to look, the whole page by default
 */
export function hydrateIcons(root: ParentNode = document): void {
    for (const slot of root.querySelectorAll<HTMLElement>('[data-icon]')) {
        const name = slot.dataset['icon'];
        if (name !== undefined && name in ICON_PATHS) { replaceContent(slot, icon(name as IconName)); }
    }
}
