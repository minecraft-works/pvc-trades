/**
 * Right-click menu on a trade row: copy the shop's coordinates, a sentence
 * about the trade that can be pasted in chat, or an advertisement; and per
 * item of the trade, open its Minecraft Wiki page or search who else sells it
 * or takes it as payment, and plan buying the sold item in bulk. On a
 * selected row the menu acts on every selected trade. The menu itself
 * (trade-context-menu-view.ts) loads on first use or when prefetched.
 *
 * @module rendering/trade-context-menu
 */

import { loadOnce } from '../app/load-once.js';
import { CONTEXT_MENU } from '../constants.js';
import type { FilterResult } from '../types.js';
import type { MenuPosition } from './context-menu-popup.js';
import type { ContextMenuActions, ContextMenuView } from './trade-context-menu-view.js';

const loadView = loadOnce(() => import('./trade-context-menu-view.js'));

/**
 * Load the menu's code (once) without opening it, so the first right-click opens it at once
 * @returns The load; a failed one is retried on the next call
 */
export function loadTradeContextMenu(): Promise<unknown> {
    return loadView();
}

/** Public API of the trade context menu */
export interface TradeContextMenu {
    /** Open the menu for trades; closing it returns focus to `row` */
    open: (results: readonly FilterResult[], position: MenuPosition, row: HTMLElement) => void;
    /** Open the menu on right-click, the Menu key or a long press of `row` */
    bind: (row: HTMLElement, result: FilterResult) => void;
}

/** What the trade menu needs from the app */
export interface TradeContextMenuDeps extends ContextMenuActions {
    /** Trades a menu opened on `result` acts on: the selection when `result` is part of it, otherwise just `result` */
    readonly getTargets: (result: FilterResult) => readonly FilterResult[];
}

/**
 * Create the context menu. Its element is added to the page on first use.
 * @param deps - What the menu needs from the app
 * @returns The menu handler
 */
export function createTradeContextMenu(deps: TradeContextMenuDeps): TradeContextMenu {
    const { getTargets } = deps;
    let view: ContextMenuView | undefined;

    function open(results: readonly FilterResult[], position: MenuPosition, row: HTMLElement): void {
        loadView().then(({ createContextMenuView }) => {
            view ??= createContextMenuView(deps);
            view.open(results, position, row);
        }).catch((error: unknown) => {
            console.warn('Failed to open the trade menu:', error);
        });
    }

    /**
     * Touch has no right-click: a long press opens the menu. Android also
     * sends `contextmenu` after a long press and iOS does not, so both open it
     * and the one that comes second is ignored.
     * @param row - Trade row to open the menu from
     * @param result - Trade the row shows
     */
    function bind(row: HTMLElement, result: FilterResult): void {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let start: MenuPosition = { x: 0, y: 0 };
        let longPressed = false;
        const cancel = (): void => {
            clearTimeout(timer);
            timer = undefined;
        };

        row.addEventListener('pointerdown', (event) => {
            longPressed = false;
            if (event.pointerType !== 'touch') { return; }
            start = { x: event.clientX, y: event.clientY };
            timer = setTimeout(() => {
                longPressed = true;
                open(getTargets(result), start, row);
            }, CONTEXT_MENU.LONG_PRESS_MS);
        });
        row.addEventListener('pointermove', (event) => {
            if (timer && Math.hypot(event.clientX - start.x, event.clientY - start.y) > CONTEXT_MENU.LONG_PRESS_TOLERANCE_PX) { cancel(); }
        });
        for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
            row.addEventListener(type, cancel);
        }
        // Lifting the finger after a long press must not also open the map
        row.addEventListener('click', (event) => {
            if (!longPressed) { return; }
            longPressed = false;
            event.stopPropagation();
        });
        row.addEventListener('contextmenu', (event) => {
            event.preventDefault();
            if (longPressed) { return; }
            // The browser got there before the timer: still a long press, so don't open again or click through
            if (timer) {
                cancel();
                longPressed = true;
            }
            // Opened from the keyboard (Menu key, Shift+F10) there is no pointer position
            const { left, bottom } = row.getBoundingClientRect();
            const fromKeyboard = event.clientX === 0 && event.clientY === 0;
            open(getTargets(result), fromKeyboard ? { x: left, y: bottom } : { x: event.clientX, y: event.clientY }, row);
        });
    }

    return { open, bind };
}
