/**
 * Toast notifications: short messages in the `#toast-region` live region,
 * optionally with an action button. This entry point is tiny; the view
 * (toast-view.ts) loads on the first toast (ADR-021).
 *
 * @module rendering/toast
 */

import { loadOnce } from '../app/load-once.js';
import type { ToastOptions } from './toast-model.js';

const loadView = loadOnce(() => import('./toast-view.js'));

/**
 * Show a toast. Up to `TOAST.MAX_VISIBLE` stack; a newer one closes the
 * oldest. While a modal dialog is open the toast shows inside it.
 * @param options - Message, optional action, timeout (0 = until dismissed) and tone
 * @example
 * showToast({ message: 'A new version is available', action: { label: 'Reload', run: () => location.reload() }, timeoutMs: 0 });
 */
export function showToast(options: ToastOptions): void {
    loadView().then(({ showToastNow }) => { showToastNow(options); }).catch((error: unknown) => {
        console.warn(`Failed to show the message "${options.message}":`, error);
    });
}

/**
 * Handle a feature whose code could not be loaded: log it and ask the user to try again
 * @param feature - What failed to load, e.g. "the map"
 * @returns The error handler
 */
export function toastLoadFailure(feature: string): (error: unknown) => void {
    return (error) => {
        console.warn(`Failed to load ${feature}:`, error);
        showToast({ message: `Couldn't load ${feature}. Check your connection and try again.`, tone: 'alert' });
    };
}
