/**
 * Line icons drawn in the text colour, in the style of the search fields' ✕:
 * one look for the controls in dialogs instead of colour emoji.
 *
 * @module rendering/icons
 */

import { html, type TemplateResult } from 'lit-html';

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
} as const;

/** Name of an icon */
type IconName = keyof typeof ICON_PATHS;

/**
 * An icon, hidden from assistive technology: its button carries the label
 * @param name - Which icon
 * @returns SVG template
 */
export function icon(name: IconName): TemplateResult {
    return html`<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="${ICON_PATHS[name]}"></path></svg>`;
}
