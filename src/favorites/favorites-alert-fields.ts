/**
 * Price alert controls in the watchlist dialog (ADR-030): a watched item's
 * target price fields, its alert toggle, and the bar that turns system
 * notifications on.
 *
 * @module favorites/favorites-alert-fields
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import type { FavoriteItem, FavoriteTargetPrice } from '../types.js';
import { FavoriteTargetPriceSchema } from '../types.js';
import { disableNotifications, enableNotifications, getNotificationState } from './alert-notifications.js';
import { formatAlertPrice, isAlerting } from './price-alerts.js';

/** Currencies offered when an item has no offers to take them from */
const DEFAULT_CURRENCIES = ['diamond', 'emerald'] as const;

const AMOUNT_SELECTOR = '.favorites-target-amount';
const CURRENCY_SELECTOR = '.favorites-target-currency';

/**
 * A currency's name for display
 * @param currency - Lowercase valuation name, e.g. 'diamond'
 * @returns e.g. 'Diamond'
 */
function currencyLabel(currency: string): string {
    return currency.charAt(0).toUpperCase() + currency.slice(1);
}

/**
 * A watched item's target price as shown in its row
 * @param fav - The watched item
 * @returns e.g. '≤ 12 Diamond', or '' without a target
 */
export function targetText(fav: FavoriteItem): string {
    const target = fav.targetPrice;
    return target ? `≤ ${formatAlertPrice(target.amount)} ${currencyLabel(target.currency)}` : '';
}

const ALERT_TITLES = {
    on: 'Price alert on: click to turn it off',
    off: 'Price alert off: click to turn it on',
    unavailable: 'Set a target price or a deal threshold to get alerts',
} as const;

/**
 * The alert toggle of a watched item's row; disabled until it has a target price or deal threshold
 * @param fav - The watched item
 * @returns Toggle button
 */
export function alertToggleTemplate(fav: FavoriteItem): TemplateResult {
    const canAlert = fav.targetPrice !== undefined || fav.maxDeviation !== undefined;
    const on = isAlerting(fav);
    let title: string = on ? ALERT_TITLES.on : ALERT_TITLES.off;
    if (!canAlert) { title = ALERT_TITLES.unavailable; }
    return html`<button type="button" class="alert-favorite ${on ? 'active' : ''}" data-item="${fav.itemName}"
        aria-pressed="${on}" aria-label="Price alert for ${fav.itemName}" title="${title}" ?disabled=${!canAlert}>${on ? '🔔' : '🔕'}</button>`;
}

/**
 * The target price fields of a row in edit mode
 * @param fav - The watched item
 * @param currencies - Currencies the item is sold for, most offers first (lowercase)
 * @returns "Alert ≤ [amount] [currency]"
 */
export function targetFieldsTemplate(fav: FavoriteItem, currencies: readonly string[]): TemplateResult {
    const selected = fav.targetPrice?.currency ?? currencies[0] ?? DEFAULT_CURRENCIES[0];
    const choices = [...new Set([selected, ...currencies, ...DEFAULT_CURRENCIES])];
    return html`
        <div class="favorites-target-field">
            <label class="favorites-target-label">Alert ≤
                <input type="number" class="favorites-target-amount" min="0" step="any" inputmode="decimal"
                    placeholder="price" aria-label="Alert price per item for ${fav.itemName}"
                    title="Alert me when one is offered at or below this price (leave empty for no target)"
                    .value=${fav.targetPrice ? String(fav.targetPrice.amount) : ''}>
            </label>
            <select class="favorites-target-currency" aria-label="Alert price currency">
                ${choices.map(currency => html`<option value="${currency}" ?selected=${currency === selected}>${currencyLabel(currency)}</option>`)}
            </select>
        </div>
    `;
}

/** A row's target price fields, read */
export type TargetFields =
    | { readonly valid: true; readonly target: FavoriteTargetPrice | undefined }
    | { readonly valid: false };

/**
 * Read a row's target price fields; an invalid amount is marked on the field
 * @param itemRow - A watched item's row in edit mode
 * @returns The target (undefined when the amount is empty), or invalid
 */
export function readTargetFields(itemRow: HTMLElement): TargetFields {
    const amountInput = itemRow.querySelector(AMOUNT_SELECTOR);
    const currencySelect = itemRow.querySelector(CURRENCY_SELECTOR);
    if (!(amountInput instanceof HTMLInputElement) || !(currencySelect instanceof HTMLSelectElement)) {
        return { valid: true, target: undefined };
    }
    const text = amountInput.value.trim();
    // Text the browser cannot read as a number (e.g. "1e") also leaves the value empty
    if (!text && !amountInput.validity.badInput) {
        amountInput.setAttribute('aria-invalid', 'false');
        return { valid: true, target: undefined };
    }
    const target = { amount: Number(text), currency: currencySelect.value };
    const valid = FavoriteTargetPriceSchema.safeParse(target).success;
    amountInput.setAttribute('aria-invalid', String(!valid));
    if (!valid) {
        amountInput.focus();
        return { valid: false };
    }
    return { valid: true, target };
}

/** What the notifications bar needs */
export interface AlertsBarDeps {
    /** Whether any watched item has alerts on */
    readonly hasAlerts: () => boolean;
    /** Called after notifications were turned on or off */
    readonly onChange: () => void;
}

/**
 * Render the bar under the watchlist that turns system notifications on or
 * off; shown only while an item has alerts on and the browser supports them
 * @param container - The bar element
 * @param deps - Alerts check and change callback
 */
export function renderAlertsBar(container: HTMLElement, deps: AlertsBarDeps): void {
    const state = getNotificationState();
    const rerender = (): void => {
        renderAlertsBar(container, deps);
        deps.onChange();
    };
    const enable = (): void => {
        // The permission prompt must come from this click
        void enableNotifications().then(rerender);
    };
    const disable = (): void => {
        disableNotifications();
        rerender();
    };
    const show = deps.hasAlerts() && state !== 'unsupported';
    container.classList.toggle('hidden', !show);
    render(show ? alertsBarTemplate(state, enable, disable) : nothing, container);
}

function alertsBarTemplate(state: ReturnType<typeof getNotificationState>, enable: () => void, disable: () => void): TemplateResult {
    if (state === 'blocked') {
        return html`<p class="favorites-alerts-note">Notifications are blocked in browser settings. Alerts still show on this page.</p>`;
    }
    if (state === 'on') {
        return html`<p class="favorites-alerts-note">Notifications on: alerts also show while this tab is in the background.</p>
            <button type="button" class="favorites-notify-btn" @click=${disable}>Turn off notifications</button>`;
    }
    return html`<p class="favorites-alerts-note">Alerts show on this page. Get them while this tab is in the background too:</p>
        <button type="button" class="favorites-notify-btn" @click=${enable}>Enable notifications</button>`;
}
