/**
 * Line icons drawn in the text colour, in the style of the search fields' ✕:
 * one look for the controls in dialogs instead of colour emoji.
 *
 * @module rendering/icons
 */

import { html, type TemplateResult } from 'lit-html';

import { replaceContent } from './render.js';

/** Path data of the icons the first render needs, on a 16Ã—16 grid; the others are in icons-extra.ts */
const ICON_PATHS = {
    close: 'M4 4l8 8M12 4l-8 8',
    cart: 'M1.5 2.5h2l1.5 7.5h7.5l1.5-5.5H4.2M6.5 13h.01M11.5 13h.01',
    pin: 'M8 14.5s4.5-4 4.5-8a4.5 4.5 0 0 0-9 0c0 4 4.5 8 4.5 8zM8 6.5h.01',
    swap: 'M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13',
    trend: 'M2 12l4-4 3 3 5-6M10.5 5h3.5v3.5',
    scale: 'M8 3v10.5M5.5 13.5h5M3 4.5h10M3 4.5L1.5 9a1.5 1.5 0 0 0 3 0zm10 0L11.5 9a1.5 1.5 0 0 0 3 0z',
    star: 'M8 2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2l-3.6 1.9.7-4-2.9-2.8 4-.6z',
    bookmark: 'M4 2.5h8a1 1 0 0 1 1 1V14l-5-3-5 3V3.5a1 1 0 0 1 1-1z',
    target: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    refresh: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3',
    globe: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM2.5 8h11M8 2.5c-2 1.7-2 9.3 0 11M8 2.5c2 1.7 2 9.3 0 11',
    flame: 'M8 14c-2.5 0-4-1.7-4-4 0-2 1.5-3 2-5 1 .8 1.5 1.5 1.7 2.5C8.5 6 9 4.5 8.5 2c2.5 1.5 3.5 4 3.5 6.5 0 2.8-1.5 5.5-4 5.5z',
    store: 'M2 6l1-3h10l1 3M2 6a2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0M3.5 8.5v5h9v-5M6.5 13.5v-3h3v3',
    info: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 7.5V11M8 5.2h.01',
    help: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM6.3 6.4a1.8 1.8 0 1 1 2.4 1.7c-.5.2-.7.6-.7 1.1v.3M8 11.2h.01',
    arrowUpRight: 'M5 11l6-6M6 5h5v5',
    trash: 'M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.5 9h6l.5-9M7 7v4M9 7v4',
    plus: 'M8 3v10M3 8h10',
    minus: 'M3 8h10',
} as const;

/** Name of an icon */
export type IconName = keyof typeof ICON_PATHS;

/**
 * An icon from path data, hidden from assistive technology: its button carries the label
 * @param path - Path data on a 16Ã—16 grid
 * @returns SVG template
 */
export function svgIcon(path: string): TemplateResult {
    return html`<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"></path></svg>`;
}

/**
 * One of the icons the first render needs
 * @param name - Which icon
 * @returns SVG template
 */
export function icon(name: IconName): TemplateResult {
    return svgIcon(ICON_PATHS[name]);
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
