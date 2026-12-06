/**
 * The header's help button and the "?" key (app/keyboard.ts). The dialog
 * (dialogs/help-dialog.ts) loads on demand (ADR-021): it starts loading when
 * the pointer or the focus reaches the button, so it is usually there by the click.
 *
 * @module app/help-setup
 */

import { showToast } from '../rendering/toast.js';
import { getElement } from './dom.js';
import { loadOnce } from './load-once.js';

const LOAD_FAILED_MESSAGE = "Couldn't load the help. Check your connection and try again.";

const loadHelp = loadOnce(() => import('../dialogs/help-dialog.js'));

/** Start loading the dialog's code before the click */
function prefetchHelp(): void {
    loadHelp().catch(() => { /* tried again on the click */ });
}

/** Open the help dialog, loading its code first if needed; a failed load is told in a toast */
export function openHelpDialog(): void {
    loadHelp().then(({ openHelp }) => { openHelp(); }).catch((error: unknown) => {
        console.warn('Failed to load the help:', error);
        showToast({ message: LOAD_FAILED_MESSAGE, tone: 'alert' });
    });
}

/** Open the help from the header's help button */
export function setupHelp(): void {
    const button = getElement('open-help');
    button.addEventListener('pointerenter', prefetchHelp, { once: true });
    button.addEventListener('focus', prefetchHelp, { once: true });
    button.addEventListener('click', openHelpDialog);
}
