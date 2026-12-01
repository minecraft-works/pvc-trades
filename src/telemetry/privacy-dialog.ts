/**
 * The privacy dialog: explains what the anonymous reports contain and lets
 * the visitor turn them off. Loaded on demand when its link is clicked; the
 * text is in index.html.
 *
 * @module telemetry/privacy-dialog
 */

import { STORAGE_KEYS } from '../constants.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { isOptedOut } from './consent.js';

function remember(reportsOn: boolean): void {
    try {
        if (reportsOn) {
            localStorage.removeItem(STORAGE_KEYS.TELEMETRY);
        } else {
            localStorage.setItem(STORAGE_KEYS.TELEMETRY, 'off');
        }
    } catch {
        // Without storage the choice cannot be remembered
    }
}

/** Open the dialog, showing the current setting */
export function openPrivacyDialog(): void {
    const dialog = document.querySelector<HTMLDialogElement>('#privacy-dialog');
    const checkbox = dialog?.querySelector<HTMLInputElement>('#privacy-reports');
    if (!dialog || !checkbox) { return; }
    checkbox.checked = !isOptedOut();
    if (dialog.dataset['wired'] === undefined) {
        dialog.dataset['wired'] = '';
        checkbox.addEventListener('change', () => { remember(checkbox.checked); });
        dialog.querySelector('#close-privacy')?.addEventListener('click', () => { dialog.close(); });
    }
    openDialog(dialog);
}
