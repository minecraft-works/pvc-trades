/**
 * The trade row context menu itself, loaded on demand (ADR-021) by
 * trade-context-menu.ts: building and placing the menu, keyboard and
 * pointer handling while open, and copying to the clipboard.
 *
 * @module rendering/trade-context-menu-view
 */

import { html } from 'lit-html';

import { CONTEXT_MENU } from '../constants.js';
import { formatAdvertisement, formatChatMessages, formatCoordinatesList } from '../trade-share.js';
import type { FilterResult } from '../types.js';
import { replaceContent } from './render.js';

/** Where the menu opens, in viewport pixels */
export interface MenuPosition {
    readonly x: number;
    readonly y: number;
}

/** The menu element and its opening */
export interface ContextMenuView {
    /** Open the menu for trades; closing it returns focus to `row` */
    readonly open: (results: readonly FilterResult[], position: MenuPosition, row: HTMLElement) => void;
}

/**
 * Create the menu. Its element is added to the page on first use.
 * @returns The menu's opener
 */
export function createContextMenuView(): ContextMenuView {
    let menu: HTMLElement | undefined;
    let closeCurrent: (() => void) | undefined;

    function getMenu(): HTMLElement {
        if (menu) { return menu; }
        menu = document.createElement('div');
        menu.className = 'context-menu hidden';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Copy trade');
        document.body.append(menu);
        return menu;
    }

    function place(element: HTMLElement, position: MenuPosition): void {
        const { width, height } = element.getBoundingClientRect();
        const left = Math.max(0, Math.min(position.x, globalThis.innerWidth - width));
        const top = Math.max(0, Math.min(position.y, globalThis.innerHeight - height));
        element.style.left = `${left}px`;
        element.style.top = `${top}px`;
    }

    function open(results: readonly FilterResult[], position: MenuPosition, row: HTMLElement): void {
        closeCurrent?.();
        const element = getMenu();
        const abort = new AbortController();
        const { signal } = abort;

        const close = (restoreFocus: boolean): void => {
            abort.abort();
            element.classList.add('hidden');
            closeCurrent = undefined;
            if (restoreFocus) { row.focus(); }
        };
        closeCurrent = () => close(false);

        const copy = async (text: string, button: HTMLElement): Promise<void> => {
            try {
                await navigator.clipboard.writeText(text);
                button.textContent = 'Copied ✓';
            } catch {
                button.textContent = 'Copy failed';
            }
            setTimeout(() => { if (!signal.aborted) { close(true); } }, CONTEXT_MENU.COPY_FEEDBACK_MS);
        };
        const onCopy = (text: string) => (event: Event): void => {
            if (event.currentTarget instanceof HTMLElement) { void copy(text, event.currentTarget); }
        };

        const trades = results.map(result => result.trade);
        const suffix = results.length > 1 ? ` (${results.length} trades)` : '';
        replaceContent(element, html`
            <button type="button" role="menuitem" data-copy="coordinates" @click=${onCopy(formatCoordinatesList(trades))}>Copy coordinates${suffix}</button>
            <button type="button" role="menuitem" data-copy="message" @click=${onCopy(formatChatMessages(results))}>Copy chat message${suffix}</button>
            <button type="button" role="menuitem" data-copy="advertisement" @click=${onCopy(formatAdvertisement(results))}>Copy advertisement${suffix}</button>
        `);
        element.classList.remove('hidden');
        // A text selection left by the press would show the browser's own toolbar over the menu
        globalThis.getSelection()?.removeAllRanges();
        place(element, position);

        const items = [...element.querySelectorAll<HTMLElement>('[role="menuitem"]')];
        items[0]?.focus();

        document.addEventListener('pointerdown', (event) => {
            if (!(event.target instanceof Node) || !element.contains(event.target)) { close(false); }
        }, { signal, capture: true });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                close(true);
                return;
            }
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') { return; }
            const step = event.key === 'ArrowDown' ? 1 : -1;
            event.preventDefault();
            const current = items.findIndex(item => item === document.activeElement);
            items[(current + step + items.length) % items.length]?.focus();
        }, { signal });
        // The row under the menu moves or disappears on scroll and resize
        globalThis.addEventListener('scroll', () => close(false), { signal, capture: true });
        globalThis.addEventListener('resize', () => close(false), { signal });
        globalThis.addEventListener('blur', () => close(false), { signal });
    }

    return { open };
}
