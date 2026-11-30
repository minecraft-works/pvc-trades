/**
 * Dialog utility functions
 * 
 * Shared helpers for dialog management including backdrop close handling.
 * 
 * @module dialogs/dialog-utils
 */

// ============================================================================
// Dialog Backdrop Close
// ============================================================================

/** Dialogs that already close on a backdrop click */
const backdropCloseDialogs = new WeakSet<HTMLDialogElement>();

/**
 * Set up a dialog to close when clicking on backdrop (outside the dialog box).
 * Only closes if both mousedown and mouseup happen outside the dialog,
 * preventing accidental closes when panning a map and releasing outside.
 * Safe to call more than once: a dialog is only set up the first time.
 * @param dialog - The dialog element to configure for backdrop-close behavior
 */
export function setupDialogBackdropClose(dialog: HTMLDialogElement): void {
    if (backdropCloseDialogs.has(dialog)) { return; }
    backdropCloseDialogs.add(dialog);
    let mouseDownOutside = false;
    
    // Only the backdrop itself counts: content that sticks out of the dialog
    // box (like player markers around the round map) does not close it
    const isOutsideDialog = (event: MouseEvent): boolean => {
        if (event.target !== dialog) { return false; }
        const rect = dialog.getBoundingClientRect();
        return (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
        );
    };
    
    dialog.addEventListener('mousedown', event => {
        mouseDownOutside = isOutsideDialog(event);
    });
    
    dialog.addEventListener('click', event => {
        if (mouseDownOutside && isOutsideDialog(event)) {
            dialog.close();
        }
        mouseDownOutside = false;
    });
}

// ============================================================================
// Dialog Open Helper
// ============================================================================

/** Controls that can take the initial focus in a dialog */
const FOCUSABLE_SELECTOR = ':is(button, input, select, textarea, a[href], [tabindex]):not([disabled], [hidden], [tabindex="-1"], [type="hidden"])';

/**
 * The control that should have the focus when a dialog opens: one marked
 * `autofocus`, otherwise the first focusable control
 * @param dialog - Open dialog
 * @returns Control to focus, or undefined if the dialog has none
 */
function getInitialFocus(dialog: HTMLDialogElement): HTMLElement | undefined {
    return dialog.querySelector<HTMLElement>('[autofocus]') ?? dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? undefined;
}

/** Where the focus goes when the opener is gone and no row for it can be found */
const FALLBACK_FOCUS_SELECTOR = '#searchWant';

/**
 * What to give the focus back to: the opener itself, or, when the results
 * were re-rendered while the dialog was open (the virtual list replaces
 * rows), the row for the same trade, or else the search field
 * @param opener - Element that had the focus when the dialog opened
 * @param tradeKey - Trade key of the row the opener was in, if any
 * @returns Element to focus, or undefined to leave the focus alone
 */
function findFocusTarget(opener: Element | null, tradeKey: string | undefined): HTMLElement | undefined {
    if (!(opener instanceof HTMLElement) || opener === document.body) { return undefined; }
    if (opener.isConnected) { return opener; }
    const row = tradeKey === undefined
        ? undefined
        : document.querySelector<HTMLElement>(`#results [data-trade-key="${CSS.escape(tradeKey)}"]`);
    return row ?? document.querySelector<HTMLElement>(FALLBACK_FOCUS_SELECTOR) ?? undefined;
}

/**
 * Give the focus back to the control that opened a dialog, unless it has
 * moved on since (to another dialog, or a control outside this one)
 * @param dialog - The dialog that closed
 * @param opener - Element that had the focus when the dialog opened
 * @param tradeKey - Trade key of the row the opener was in, if any
 */
function restoreFocus(dialog: HTMLDialogElement, opener: Element | null, tradeKey: string | undefined): void {
    const active = document.activeElement;
    const focusLost = active === null || active === document.body || dialog.contains(active);
    if (focusLost) {
        findFocusTarget(opener, tradeKey)?.focus();
    }
}

/**
 * Open a modal dialog: the one way to open one, so that every dialog behaves
 * the same. Prepares its content, shows it modally, moves the focus into it
 * (`autofocus` control or first focusable control), closes it on a backdrop
 * click, and gives the focus back to the opener when it closes.
 *
 * @param dialogOrId - The dialog element, or its ID (without #)
 * @param prepare - Optional callback to prepare content before showing
 */
export function openDialog(dialogOrId: HTMLDialogElement | string, prepare?: () => void): void {
    const dialog = typeof dialogOrId === 'string'
        ? document.querySelector<HTMLDialogElement>(`#${dialogOrId}`)
        : dialogOrId;
    if (!dialog) {
        return;
    }

    if (prepare) {
        prepare();
    }
    if (dialog.open) { return; }

    const opener = document.activeElement;
    const tradeKey = opener?.closest<HTMLElement>('[data-trade-key]')?.dataset.tradeKey;
    setupDialogBackdropClose(dialog);
    dialog.showModal();
    if (document.activeElement === dialog || !dialog.contains(document.activeElement)) {
        getInitialFocus(dialog)?.focus();
    }
    dialog.addEventListener('close', () => { restoreFocus(dialog, opener, tradeKey); }, { once: true });
}
