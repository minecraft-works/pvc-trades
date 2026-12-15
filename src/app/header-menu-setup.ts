/**
 * The right-click menus of the header's cart and watchlist buttons: this is
 * only the part that must run at startup, the menu itself (`header-menu.ts`)
 * loads on demand (ADR-021).
 *
 * @module app/header-menu-setup
 */

import { CONTEXT_MENU } from '../constants/thresholds.js';
import type { App } from './app.js';
import { getElement } from './dom.js';
import { loadOnce } from './load-once.js';

/**
 * Load the menus' code (once) without opening one, so the first right-click opens it at once
 * @returns The load; a failed one is retried on the next call
 */
export const loadHeaderMenu = loadOnce(() => import('./header-menu.js'));

/**
 * Open a menu on right-click, a long press, or the Menu key / Shift+F10 of a
 * focused button. Android also sends `contextmenu` after a long press and iOS
 * does not, so both open it and the one that comes second is ignored.
 * @param app - The app's handlers
 */
export function setupHeaderMenus(app: App): void {
    for (const [id, kind] of [['open-cart', 'cart'], ['open-watchlist', 'watchlist']] as const) {
        const button = getElement(id);
        let timer: ReturnType<typeof setTimeout> | undefined;
        let start = { x: 0, y: 0 };
        let longPressed = false;
        const cancel = (): void => {
            clearTimeout(timer);
            timer = undefined;
        };
        const open = (position: { x: number; y: number }): void => {
            loadHeaderMenu().then(({ openHeaderMenu }) => { openHeaderMenu(kind, position, button, app); }).catch((error: unknown) => {
                console.warn('Failed to open the menu:', error);
            });
        };

        button.addEventListener('pointerdown', (event) => {
            longPressed = false;
            if (event.pointerType !== 'touch') { return; }
            start = { x: event.clientX, y: event.clientY };
            timer = setTimeout(() => {
                longPressed = true;
                open(start);
            }, CONTEXT_MENU.LONG_PRESS_MS);
        });
        button.addEventListener('pointermove', (event) => {
            if (timer && Math.hypot(event.clientX - start.x, event.clientY - start.y) > CONTEXT_MENU.LONG_PRESS_TOLERANCE_PX) { cancel(); }
        });
        for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
            button.addEventListener(type, cancel);
        }
        // Lifting the finger after a long press must not also open the dialog: this runs before the button's own click handler
        button.addEventListener('click', (event) => {
            if (!longPressed) { return; }
            longPressed = false;
            event.stopImmediatePropagation();
        }, { capture: true });
        button.addEventListener('contextmenu', (event) => {
            event.preventDefault();
            if (longPressed) { return; }
            if (timer) {
                cancel();
                longPressed = true;
            }
            // Opened from the keyboard there is no pointer position
            const { left, bottom } = button.getBoundingClientRect();
            const fromKeyboard = event.clientX === 0 && event.clientY === 0;
            open(fromKeyboard ? { x: left, y: bottom } : { x: event.clientX, y: event.clientY });
        });
    }
}
