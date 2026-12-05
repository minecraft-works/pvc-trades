/**
 * The right-click menus of the header's cart and watchlist buttons: this is
 * only the part that must run at startup, the menu itself (`header-menu.ts`)
 * loads on demand (ADR-021).
 *
 * @module app/header-menu-setup
 */

import type { App } from './app.js';
import { getElement } from './dom.js';
import { loadOnce } from './load-once.js';

/**
 * Load the menus' code (once) without opening one, so the first right-click opens it at once
 * @returns The load; a failed one is retried on the next call
 */
export const loadHeaderMenu = loadOnce(() => import('./header-menu.js'));

/**
 * Open a menu on right-click, or on the Menu key / Shift+F10 of a focused button
 * @param app - The app's handlers
 */
export function setupHeaderMenus(app: App): void {
    for (const [id, kind] of [['open-cart', 'cart'], ['open-watchlist', 'watchlist']] as const) {
        const button = getElement(id);
        button.addEventListener('contextmenu', (event) => {
            event.preventDefault();
            // Opened from the keyboard there is no pointer position
            const { left, bottom } = button.getBoundingClientRect();
            const fromKeyboard = event.clientX === 0 && event.clientY === 0;
            const position = fromKeyboard ? { x: left, y: bottom } : { x: event.clientX, y: event.clientY };
            loadHeaderMenu().then(({ openHeaderMenu }) => { openHeaderMenu(kind, position, button, app); }).catch((error: unknown) => {
                console.warn('Failed to open the menu:', error);
            });
        });
    }
}
