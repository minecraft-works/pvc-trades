/**
 * The cart dialog's Cart/Route tabs and the player name field on the Route tab.
 *
 * @module app/cart-tabs
 */

import { SELECTORS } from '../constants/selectors.js';
import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { cartStore } from '../stores/index.js';
import type { App } from './app.js';

const TAB_CART_SELECTOR = '#tab-cart';
const TAB_NAVIGATE_SELECTOR = '#tab-navigate';

/** A tab of the cart dialog */
export type CartTab = 'cart' | 'navigate';

/**
 * Wire up the tab buttons, with arrow keys moving between them
 * @param app - The app's handlers
 */
export function setupCartTabs(app: App): void {
    const tabCart = document.querySelector(TAB_CART_SELECTOR);
    const tabNavigate = document.querySelector(TAB_NAVIGATE_SELECTOR);

    tabCart?.addEventListener('click', () => { switchTab(app, 'cart'); });
    tabNavigate?.addEventListener('click', () => { switchTab(app, 'navigate'); });

    // Arrow keys move between tabs (WAI-ARIA tabs pattern)
    document.querySelector('.cart-tabs')?.addEventListener('keydown', (event) => {
        if (!(event instanceof KeyboardEvent) || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) { return; }
        event.preventDefault();
        const isCartActive = tabCart?.classList.contains('active') ?? true;
        switchTab(app, isCartActive ? 'navigate' : 'cart');
        document.querySelector<HTMLElement>(isCartActive ? TAB_NAVIGATE_SELECTOR : TAB_CART_SELECTOR)?.focus();
    });
}

/**
 * Mark a tab as selected/unselected for assistive technology and keyboard focus
 * @param selector - CSS selector for the tab button
 * @param selected - Whether the tab is selected
 */
function setTabSelected(selector: string, selected: boolean): void {
    const tab = document.querySelector<HTMLElement>(selector);
    if (!tab) { return; }
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
}

/**
 * Toggle CSS class on an element if it exists
 * @param selector - CSS selector for the target element
 * @param active - Whether to add (true) or remove (false) the active class
 */
function setActive(selector: string, active: boolean): void {
    const element = document.querySelector(selector);
    if (!element) { return; }
    element.classList.toggle('active', active);
}

/**
 * Toggle CSS class 'hidden' on an element if it exists
 * @param selector - CSS selector for the target element
 * @param hidden - Whether to add (true) or remove (false) the hidden class
 */
function setHidden(selector: string, hidden: boolean): void {
    const element = document.querySelector(selector);
    if (!element) { return; }
    element.classList.toggle('hidden', hidden);
}

/**
 * Show a tab of the cart dialog and remember it for next time
 * @param app - The app's handlers
 * @param tab - Tab to show
 */
export function switchTab(app: App, tab: CartTab): void {
    const isCart = tab === 'cart';

    setActive(TAB_CART_SELECTOR, isCart);
    setActive(TAB_NAVIGATE_SELECTOR, !isCart);
    setTabSelected(TAB_CART_SELECTOR, isCart);
    setTabSelected(TAB_NAVIGATE_SELECTOR, !isCart);
    setActive('#tab-content-cart', isCart);
    setActive('#tab-content-navigate', !isCart);
    setHidden('#clear-cart', !isCart || cartStore.isEmpty);
    setHidden('#start-navigation', isCart);

    if (!isCart) {
        app.navigation.renderNavigateTab();
    }

    localStorage.setItem(STORAGE_KEYS.NAV_TAB, tab);
}

/**
 * Show the tab that was open last time
 * @param app - The app's handlers
 */
export function restoreActiveTab(app: App): void {
    const savedTab = localStorage.getItem(STORAGE_KEYS.NAV_TAB);
    if (savedTab === 'navigate') {
        switchTab(app, 'navigate');
    } else {
        switchTab(app, 'cart');
    }
}

/** Restore the saved player name and save it as it is typed */
export function setupPlayerNameInput(): void {
    const input = document.querySelector<HTMLInputElement>(SELECTORS.PLAYER_NAME_INPUT);
    if (!input) {
        return;
    }

    // Restore saved player name
    const savedName = localStorage.getItem(STORAGE_KEYS.NAV_PLAYER);
    if (savedName) {
        input.value = savedName;
    }

    // Save on input
    input.addEventListener('input', () => {
        localStorage.setItem(STORAGE_KEYS.NAV_PLAYER, input.value);
    });
}
