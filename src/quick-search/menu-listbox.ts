/**
 * The listbox of a search field menu (see autocomplete.ts): the element, its
 * ARIA wiring and its height above a phone's on-screen keyboard, and the code
 * that renders its rows (menu-list.ts, its own chunk, ADR-021: nothing is
 * listed in the first render; it starts loading as the field is set up).
 *
 * @module quick-search/menu-listbox
 */

import { QUICK_SEARCH } from '../constants/thresholds.js';
import { getDoneBarTop } from './menu-backdrop.js';
import type * as MenuList from './menu-list.js';
import type { Selectable } from './menu-model.js';

let menuList: typeof MenuList | undefined;
let menuListLoading: Promise<typeof MenuList> | undefined;

/**
 * Load the code that renders the lists (once); a failed load is tried again on the next call
 * @returns The module
 */
export function loadMenuList(): Promise<typeof MenuList> {
    menuListLoading ??= import('./menu-list.js').then((module) => {
        menuList = module;
        return module;
    }).catch((error: unknown) => {
        menuListLoading = undefined;
        throw error;
    });
    return menuListLoading;
}

/**
 * The renderer of a list's rows, once loadMenuList() has loaded its code
 * @param list - The listbox element
 * @param idPrefix - Prefix of the option IDs, unique per list
 * @param onPick - Called with the row picked by pointer and its index
 * @returns The renderer, or undefined until the code has loaded
 */
export function createRenderer(list: HTMLUListElement, idPrefix: string, onPick: (suggestion: Selectable, index: number) => void): MenuList.MenuListRenderer | undefined {
    return menuList?.createMenuListRenderer(list, idPrefix, onPick);
}

/**
 * Keep an open list above a phone's on-screen keyboard and the bar that
 * closes the menu. The keyboard only shrinks the visual viewport, which CSS
 * viewport units don't follow, so the room below the list's top goes to
 * its max-height (--menu-room).
 * @param list - The listbox element
 */
export function fitAboveKeyboard(list: HTMLElement): void {
    if (list.classList.contains('hidden')) { return; }
    const viewport = globalThis.visualViewport;
    const visibleBottom = viewport ? viewport.offsetTop + viewport.height : globalThis.innerHeight;
    const room = Math.min(visibleBottom, getDoneBarTop() ?? visibleBottom) - list.getBoundingClientRect().top - QUICK_SEARCH.MENU_KEYBOARD_GAP_PX;
    list.style.setProperty('--menu-room', `${String(Math.round(Math.max(room, QUICK_SEARCH.MENU_MIN_HEIGHT_PX)))}px`);
}

/**
 * Create the listbox under a field and make the field its combobox. An open
 * list keeps fitting above the on-screen keyboard as it opens or closes.
 * @param input - Search field (its parent must be positioned)
 * @returns The list element
 */
export function createListbox(input: HTMLInputElement): HTMLUListElement {
    const listId = `${input.id}-suggestions`;
    const list = document.createElement('ul');
    list.id = listId;
    list.className = 'search-suggestions hidden';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Item suggestions');
    // Keep focus in the field when the list's scrollbar is dragged
    list.addEventListener('mousedown', (event) => { event.preventDefault(); });
    input.parentElement?.append(list);

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', listId);
    input.setAttribute('aria-expanded', 'false');
    // The browser's own saved-entry dropdown would stack on top of ours
    input.setAttribute('autocomplete', 'off');

    // The on-screen keyboard opening or closing resizes the visual viewport
    const fitList = (): void => { fitAboveKeyboard(list); };
    globalThis.visualViewport?.addEventListener('resize', fitList);
    globalThis.visualViewport?.addEventListener('scroll', fitList);
    return list;
}
