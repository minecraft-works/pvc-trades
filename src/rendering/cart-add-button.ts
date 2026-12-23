/**
 * The "+ Cart" button of a card that adds trades to the cart: a bargain, a
 * flip, a chain, a map art picture's sale. Stateless: its host adds the
 * trades and draws the card again, where it reads "✓ In cart" and does
 * nothing more. It stays focusable then (`aria-disabled`, not `disabled`: a
 * disabled button would drop the keyboard focus to the page), so the
 * redraw keeps the focus on it (rendering/focus-keeper.ts).
 *
 * @module rendering/cart-add-button
 */

import { html, nothing, type TemplateResult } from 'lit-html';

/** What a card's "+ Cart" button shows and does */
export interface CartAddButton {
    /** Whether the trades are in the cart already */
    readonly inCart: boolean;
    /** Accessible name: what it adds */
    readonly label: string;
    readonly title?: string | undefined;
    /** Its place in the card (flip-add, map-art-add) */
    readonly className: string;
    /** Add the trades and draw the card again */
    readonly add: () => void;
}

/**
 * A card's "+ Cart" button
 * @param button - Its state, label and action
 * @returns The button
 */
export function cartAddButtonTemplate(button: CartAddButton): TemplateResult {
    const onClick = (): void => {
        if (!button.inCart) { button.add(); }
    };
    return html`<button type="button" class="dialog-button cart-add ${button.className}" aria-label=${button.label} title=${button.title ?? nothing}
        aria-disabled=${button.inCart ? 'true' : 'false'} @click=${onClick}>${button.inCart ? '\u2713 In cart' : '+ Cart'}</button>`;
}
