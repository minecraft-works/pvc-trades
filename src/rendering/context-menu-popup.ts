/**
 * The popup behind the app's context menus, loaded on demand (ADR-021): one
 * `.context-menu` element, placed inside the viewport, closed by Escape, a
 * press outside (which does nothing else), scrolling, resizing or the window losing focus, with arrow
 * keys moving between its items. The row menu and the cart and watchlist menus
 * only say what is in it.
 *
 * @module rendering/context-menu-popup
 */

import type { TemplateResult } from 'lit-html';

import { giveFocusBack } from './focus-back.js';
import { replaceContent } from './render.js';

/** Where the menu opens, in viewport pixels */
export interface MenuPosition {
    readonly x: number;
    readonly y: number;
}

/** Closes the open menu; `restoreFocus` gives the focus back to the element the menu was opened from */
export type CloseMenu = (restoreFocus: boolean) => void;

/** What to show */
export interface MenuRequest {
    /** Accessible name of the menu */
    readonly label: string;
    readonly position: MenuPosition;
    /** Gets the focus back when the menu closes with Escape or after an action */
    readonly restoreFocusTo: HTMLElement;
    /** Container to append the menu to (defaults to `document.body`; pass an open `<dialog>` so it sits in the top layer) */
    readonly host?: HTMLElement | undefined;
    /** The menu's content: elements with `role="menuitem"` are the items. `signal` aborts when the menu closes. */
    readonly content: (close: CloseMenu, signal: AbortSignal) => TemplateResult;
}

/** Opens menus in the shared element */
export interface MenuPopup {
    readonly open: (request: MenuRequest) => void;
}

/** Items the arrow keys move between */
const ITEM_SELECTOR = '[role="menuitem"]:not([disabled])';

/**
 * A press outside the menu only closes it: the click that ends the press must
 * not also act on what lies under it (a tap on another row would open its map).
 * A press that never becomes a click (a scroll, a right-click) stops waiting at
 * the next press.
 */
function swallowNextClick(): void {
    const options = { capture: true } as const;
    const swallow = (event: Event): void => {
        event.preventDefault();
        event.stopPropagation();
        stop();
    };
    const stop = (): void => {
        document.removeEventListener('click', swallow, options);
        document.removeEventListener('pointerdown', stop, options);
        document.removeEventListener('pointercancel', stop, options);
    };
    document.addEventListener('click', swallow, options);
    document.addEventListener('pointerdown', stop, options);
    document.addEventListener('pointercancel', stop, options);
}

function placeMenu(element: HTMLElement, position: MenuPosition): void {
    element.style.left = '0px';
    element.style.top = '0px';
    const { width } = element.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    element.style.left = `${Math.max(0, Math.min(position.x, clientWidth - width))}px`;
    const { height } = element.getBoundingClientRect();
    element.style.top = `${Math.max(0, Math.min(position.y, clientHeight - height))}px`;
}

/**
 * Create the popup. Its element is added to the page on first use.
 * @returns The popup's opener
 */
export function createMenuPopup(): MenuPopup {
    let menu: HTMLElement | undefined;
    let closeCurrent: (() => void) | undefined;

    function getMenu(): HTMLElement {
        if (menu) { return menu; }
        menu = document.createElement('div');
        menu.className = 'context-menu hidden';
        menu.setAttribute('role', 'menu');
        document.body.append(menu);
        return menu;
    }

    function open(request: MenuRequest): void {
        closeCurrent?.();
        const element = getMenu();
        const host = request.host ?? document.body;
        if (element.parentElement !== host) { host.append(element); }
        const abort = new AbortController();
        const { signal } = abort;

        const close: CloseMenu = (restoreFocus) => {
            abort.abort();
            element.classList.add('hidden');
            closeCurrent = undefined;
            if (restoreFocus) { giveFocusBack(request.restoreFocusTo); }
        };
        closeCurrent = () => { close(false); };

        element.setAttribute('aria-label', request.label);
        replaceContent(element, request.content(close, signal));
        element.classList.remove('hidden');
        // A text selection left by the press would show the browser's own toolbar over the menu
        globalThis.getSelection()?.removeAllRanges();
        placeMenu(element, request.position);

        const items = (): HTMLElement[] => [...element.querySelectorAll<HTMLElement>(ITEM_SELECTOR)];
        items()[0]?.focus({ preventScroll: true });

        document.addEventListener('pointerdown', (event) => {
            if (event.target instanceof Node && element.contains(event.target)) { return; }
            close(false);
            if (event.button === 0) { swallowNextClick(); }
        }, { signal, capture: true });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close(true);
                return;
            }
            const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight';
            const backward = event.key === 'ArrowUp' || event.key === 'ArrowLeft';
            if (!forward && !backward) { return; }
            const step = forward ? 1 : -1;
            event.preventDefault();
            const list = items();
            const current = list.findIndex(item => item === document.activeElement);
            list[(current + step + list.length) % list.length]?.focus();
        }, { signal });
        // What the menu was opened on moves or disappears on scroll and resize; a long menu's own scroll keeps it.
        // Attached after the click frame settles so a scroll queued by opening the menu does not close it.
        setTimeout(() => {
            if (signal.aborted) { return; }
            globalThis.addEventListener('scroll', (event) => {
                if (event.target instanceof Node && (element.contains(event.target) || !event.target.contains(request.restoreFocusTo))) { return; }
                close(false);
            }, { signal, capture: true });
        }, 50);
        globalThis.addEventListener('resize', () => { close(false); }, { signal });
        globalThis.addEventListener('blur', () => { close(false); }, { signal });
    }

    return { open };
}
