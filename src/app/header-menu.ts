/**
 * The right-click menus of the header's cart and watchlist buttons, loaded on
 * demand (ADR-021): share and clear. Clearing
 * asks twice, since it cannot be undone. The popup itself is the row menu's.
 *
 * @module app/header-menu
 */

import { html, type TemplateResult } from 'lit-html';

import { clearCart, refreshCartButtonStates } from '../cart/cart-actions.js';
import { createMenuPopup, type MenuPosition } from '../rendering/context-menu-popup.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { replaceContent } from '../rendering/render.js';
import { cartStore } from '../stores/index.js';
import type { App } from './app.js';
import { shareCartClicked, shareWatchlistClicked } from './share-setup.js';

/** Time the Clear item waits for a confirming second click */
const CONFIRM_MS = 4000;

/** Which button's menu */
export type HeaderMenuKind = 'cart' | 'watchlist';

/** What differs between the menus */
interface MenuSpec {
    /** Accessible name of the menu and its heading */
    readonly title: string;
    /** Heading text: the title and what is in it */
    readonly heading: string;
    readonly isEmpty: boolean;
    readonly share: () => void;
    readonly clear: () => void;
}

const popup = createMenuPopup();

/**
 * A count with its noun
 * @param count - How many
 * @param noun - Singular noun
 * @returns e.g. "1 trade", "3 trades"
 */
function plural(count: number, noun: string): string {
    return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}

/**
 * What the menu of one button works on
 * @param kind - Which button
 * @param app - The app's handlers
 * @returns The menu's spec
 */
function buildSpec(kind: HeaderMenuKind, app: App): MenuSpec {
    if (kind === 'cart') {
        return {
            title: 'Cart',
            heading: `Cart · ${plural(cartStore.uniqueCount, 'trade')}`,
            isEmpty: cartStore.isEmpty,
            share: shareCartClicked,
            clear: () => {
                clearCart();
                refreshCartButtonStates();
            },
        };
    }
    const count = app.favoritesUI.count();
    return {
        title: 'Watchlist',
        heading: `Watchlist · ${plural(count, 'item')}`,
        isEmpty: count === 0,
        share: shareWatchlistClicked,
        clear: () => { app.favoritesUI.clearAll(); },
    };
}

/**
 * Open the menu of a header button
 * @param kind - Which button
 * @param position - Where the menu opens, in viewport pixels
 * @param button - The button; it gets the focus back when the menu closes
 * @param app - The app's handlers
 */
export function openHeaderMenu(kind: HeaderMenuKind, position: MenuPosition, button: HTMLElement, app: App): void {
    const spec = buildSpec(kind, app);
    popup.open({
        position,
        label: spec.title,
        restoreFocusTo: button,
        content: (close, signal) => {
            let resetTimer: ReturnType<typeof setTimeout> | undefined;
            signal.addEventListener('abort', () => { clearTimeout(resetTimer); });

            const run = (action: () => void) => (): void => {
                action();
                close(true);
            };
            const confirmClear = (event: Event): void => {
                const item = event.currentTarget;
                if (!(item instanceof HTMLElement)) { return; }
                if (resetTimer === undefined) {
                    replaceContent(item, html`${extraIcon('trash')}<span>Click again to clear</span>`);
                    item.classList.add('confirming');
                    resetTimer = setTimeout(() => {
                        resetTimer = undefined;
                        replaceContent(item, html`${extraIcon('trash')}<span>Clear</span>`);
                        item.classList.remove('confirming');
                    }, CONFIRM_MS);
                    return;
                }
                run(spec.clear)();
            };
            const row = (glyph: TemplateResult, text: string, attributes: { readonly name: string; readonly onClick: (event: Event) => void; readonly danger?: boolean }): TemplateResult =>
                html`<button type="button" role="menuitem" class="context-menu-row ${attributes.danger === true ? 'context-menu-row--danger' : ''}" data-action=${attributes.name} ?disabled=${spec.isEmpty} @click=${attributes.onClick}>${glyph}<span>${text}</span></button>`;

            return html`
                <div class="context-menu-heading" aria-hidden="true">${spec.heading}</div>
                ${row(extraIcon('share'), 'Share', { name: 'share', onClick: run(spec.share) })}
                ${row(extraIcon('trash'), 'Clear', { name: 'clear', onClick: confirmClear, danger: true })}
            `;
        },
    });
}
