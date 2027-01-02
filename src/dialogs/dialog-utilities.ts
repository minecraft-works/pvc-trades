/**
 * Dialog utility functions
 * 
 * Shared helpers for dialog management including backdrop close handling.
 * 
 * @module dialogs/dialog-utils
 */

import { MODAL_OPENED_EVENT } from '../constants/selectors.js';
import { giveFocusBack, markFocusBack } from '../rendering/focus-back.js';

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
 * Also closes the dialog on Escape unless something already handled the key
 * (open suggestions, a toast): not every browser closes a modal dialog itself.
 * @param dialog - The dialog element to configure for backdrop-close behavior
 * @param close - How it closes (the modal map goes Back, ending its history entry)
 */
export function setupDialogBackdropClose(dialog: HTMLDialogElement, close = (): void => { dialog.close(); }): void {
    if (backdropCloseDialogs.has(dialog)) { return; }
    backdropCloseDialogs.add(dialog);
    let mouseDownOutside = false;

    dialog.addEventListener('keydown', event => {
        // A dialog shown in the page (the Map view) leaves Escape to the page
        if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing && dialog.matches(':modal')) {
            event.preventDefault();
            close();
        }
    });

    // Android Back (CloseWatcher) and Escape when focus is outside the dialog
    // fire `cancel` directly on the <dialog> without bubbling `keydown` through
    // it: route through `close()` so history-backed modals end their entry
    // instead of leaving it on the stack for a later Back to re-open
    dialog.addEventListener('cancel', event => {
        if (!dialog.matches(':modal')) { return; }
        event.preventDefault();
        close();
    });
    
    // Only the backdrop itself counts: content that sticks out of the dialog
    // box does not close it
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
            close();
        }
        mouseDownOutside = false;
    });
}

// ============================================================================
// Dialog Open Helper
// ============================================================================

/** Controls that can take the initial focus in a dialog */
const FOCUSABLE_SELECTOR = 'button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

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

/** Dialogs that gave way to another and open again after it, with the control that had the focus */
const gaveWay = new WeakMap<HTMLDialogElement, HTMLElement>();

/**
 * Close a dialog that gives way to another and opens again when that one
 * closes (the cart under a route stop's map): the next openDialog() of it
 * gives the focus back to the control that had it, not its first control
 * @param dialog - The dialog giving way
 */
export function giveWay(dialog: HTMLDialogElement): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && dialog.contains(active)) { gaveWay.set(dialog, active); }
    dialog.close();
}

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
 * Whether an element is already within the viewport (focusing it must not
 * trigger a scroll jump, e.g. for a button inside a sticky footer bar)
 * @param element - Element to check
 * @returns True when any part of the element is within the viewport height
 */
function isInViewport(element: HTMLElement): boolean {
    const rect = element.getBoundingClientRect();
    return rect.height > 0 && rect.bottom > 0 && rect.top < globalThis.innerHeight;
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
        const target = findFocusTarget(opener, tradeKey);
        if (target) { giveFocusBack(target, isInViewport(target) ? { preventScroll: true } : undefined); }
    } else if (active === opener) {
        markFocusBack(active);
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
    const tradeKey = opener?.closest<HTMLElement>('[data-trade-key]')?.dataset['tradeKey'];
    setupDialogBackdropClose(dialog);
    dialog.showModal();
    dialog.dispatchEvent(new Event(MODAL_OPENED_EVENT, { bubbles: true }));
    focusOnOpen(dialog);
    dialog.addEventListener('close', () => { restoreFocus(dialog, opener, tradeKey); }, { once: true });
}

/**
 * Show a dialog in the page, not as a modal (the Map view, the Route view):
 * the page stays usable, so the focus stays where it was (a view's tab, the
 * search being typed in) instead of going into the dialog as `show()` moves it
 * @param dialog - The dialog
 */
export function showInPage(dialog: HTMLDialogElement): void {
    const focused = document.activeElement;
    const { scrollX, scrollY } = globalThis;
    dialog.show();
    if (focused instanceof HTMLElement && focused !== document.activeElement) { focused.focus({ preventScroll: true }); }
    if (globalThis.scrollX !== scrollX || globalThis.scrollY !== scrollY) { globalThis.scrollTo(scrollX, scrollY); }
}

/**
 * Move the focus into a dialog that just opened: back to the control that
 * had it when the dialog gave way, else its `autofocus` or first control
 * @param dialog - The open dialog
 */
function focusOnOpen(dialog: HTMLDialogElement): void {
    const before = gaveWay.get(dialog);
    gaveWay.delete(dialog);
    if (before?.isConnected === true && dialog.contains(before)) {
        giveFocusBack(before);
    } else if (document.activeElement === dialog || !dialog.contains(document.activeElement)) {
        getInitialFocus(dialog)?.focus();
    }
}
