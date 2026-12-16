/**
 * Line icons for the lazily loaded parts (the watchlist, the row menu), kept
 * out of icons.ts so their path data is not in the initial bundle (ADR-021).
 * Only import this from code that is itself loaded on demand.
 *
 * @module rendering/icons-extra
 */

import type { TemplateResult } from 'lit-html';

import { svgIcon } from './icons.js';

/** Path data of each icon, on a 16×16 grid */
const EXTRA_ICON_PATHS = {
    check: 'M3 8.5l3 3 7-7',
    /** A cloud: the Sync button (index.html draws the same path) */
    sync: 'M4.5 12.5a3 3 0 0 1-.3-6A4 4 0 0 1 11.9 5.6 3.5 3.5 0 0 1 11.5 12.5z',
    pencil: 'M10.5 2.5l3 3-8 8h-3v-3zM9 4l3 3',
    bell: 'M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11zM6.5 14h3',
    bellOff: 'M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11zM6.5 14h3M2 2l12 12',
    chat: 'M2.5 3h11v7.5h-6l-3 2.5v-2.5h-2z',
    megaphone: 'M2.5 6.5h3l6-3v9l-6-3h-3zM5.5 9.5l1 3.5h2',
    book: 'M2.5 3h4a1.5 1.5 0 0 1 1.5 1.5V13a1.5 1.5 0 0 0-1.5-1.5h-4zM13.5 3h-4A1.5 1.5 0 0 0 8 4.5V13a1.5 1.5 0 0 1 1.5-1.5h4z',
    share: 'M8 10V2.5M5 5.5l3-3 3 3M3.5 8.5v5h9v-5',
    eyeOff: 'M1.5 8C3 5 5.3 3.5 8 3.5S13 5 14.5 8C13 11 10.7 12.5 8 12.5S3 11 1.5 8zM6 8a2 2 0 1 0 4 0a2 2 0 1 0-4 0M2.5 2.5l11 11',
    tag: 'M2.5 3.5v4l6 6 5-5-6-6h-4a1 1 0 0 0-1 1zM5 5.75a.75.75 0 1 0 1.5 0a.75.75 0 1 0-1.5 0',
    chevronDown: 'M4 6l4 4 4-4',
    // A framed picture: the Map Art gallery's header button (index.html draws the same path)
    picture: 'M2.5 3h11v10h-11zM2.5 10.5l3.5-3.5 3 3 2-2 2.5 2.5M10.5 6h.01',
    // A cut gem: the Collectables page's header button (index.html draws the same path)
    gem: 'M4.5 2.5h7L14 6l-6 7.5L2 6zM2 6h12M6 2.5L5.5 6 8 13.5 10.5 6 10 2.5',
    // How a player travels, as the game mod says it (navigation/nav-game-extras.ts, the help): walking and swimming are arrows
    walk: 'M8 2l4.5 11L8 10.5 3.5 13z',
    swim: 'M8 1.5l3.5 8L8 8 4.5 9.5zM2 12.5c1.5-1.3 2.5-1.3 4 0s2.5 1.3 4 0 2.5-1.3 4 0',
    elytra: 'M8 3v6M8 3C5 3 2.5 6 2.5 10l2 3.5L8 9M8 3c3 0 5.5 3 5.5 7l-2 3.5L8 9',
    boat: 'M1.5 9.5h13l-2.5 3.5h-8zM8 9.5V2.5l4 5.5H8',
    minecart: 'M2 5h12l-1.5 5.5h-9zM4 12.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0M10 12.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
    horse: 'M5 14V9.5L2.5 8l1-2.5L7 3l1.5-1.5v2l3 2.5 1 8M7 6h.01',
    ride: 'M2.5 7c2 0 3.5 1.5 5.5 1.5S11.5 7 13.5 7v2.5C11.5 11 10 12 8 12s-3.5-1-5.5-2.5zM8 12v2.5',
} as const;

/** Name of an icon in this file */
export type ExtraIconName = keyof typeof EXTRA_ICON_PATHS;

/**
 * One of the icons for lazily loaded code
 * @param name - Which icon
 * @returns SVG template
 */
export function extraIcon(name: ExtraIconName): TemplateResult {
    return svgIcon(EXTRA_ICON_PATHS[name]);
}
