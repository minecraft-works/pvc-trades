/**
 * Toasts on screen, loaded on demand (ADR-021) by toast.ts: at most
 * `TOAST.MAX_VISIBLE` stacked in the `#toast-region` live region, each
 * closing after its timeout, on its close button, after its action, or on
 * Esc while focus is in it. Hovering or focusing a toast holds its timeout.
 *
 * @module rendering/toast-view
 */

import { html, nothing } from 'lit-html';

import { BOTTOM_BAR_SELECTOR, MODAL_OPENED_EVENT } from '../constants/selectors.js';
import { renderTemplate } from './render.js';
import { pushToast, type ToastOptions,toastTimeout } from './toast-model.js';

/** Toast notifications */
const TOAST = {
    /** How long a toast stays visible unless the call sets its own timeout */
    DEFAULT_TIMEOUT_MS: 6000,
    /** Toasts shown at once; a new one beyond this closes the oldest */
    MAX_VISIBLE: 3,
} as const;

const REGION_ID = 'toast-region';

/** A toast on screen */
interface Toast {
    readonly options: ToastOptions;
    readonly timeoutMs: number | undefined;
    /** Added once and removed on dismiss, so the live region announces each toast once */
    readonly element: HTMLElement;
    timer: ReturnType<typeof setTimeout> | undefined;
}

let visible: readonly Toast[] = [];

/**
 * The live region (index.html has it; created if a page lacks it)
 * @returns The region element
 */
function getRegion(): HTMLElement {
    const existing = document.querySelector<HTMLElement>(`#${REGION_ID}`);
    if (existing) { return existing; }
    const region = document.createElement('div');
    region.id = REGION_ID;
    region.className = 'toast-region';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.append(region);
    return region;
}

/**
 * The open modal dialog on top, if any: everything outside it is inert, so
 * toasts must show inside it to be seen and used
 * @returns The dialog, or undefined
 */
function topModalDialog(): HTMLDialogElement | undefined {
    try {
        return [...document.querySelectorAll<HTMLDialogElement>('dialog:modal')].at(-1);
    } catch {
        // Browsers without :modal
        return undefined;
    }
}

/**
 * Move the region into the top modal dialog while one is open, and back to the body when it closes
 * @param region - The live region
 */
function placeRegion(region: HTMLElement): void {
    const host = topModalDialog() ?? document.body;
    clearBottomBars(region);
    if (region.parentElement === host) { return; }
    host.append(region);
    if (host instanceof HTMLDialogElement) {
        host.addEventListener('close', () => {
            if (region.parentElement === host) { placeRegion(region); }
        }, { once: true });
    }
}

/**
 * How far up from the window's bottom the bars docked there reach (a touch
 * screen's "Show N trades" under a field menu, the Arrange bar): the bars
 * mark themselves `data-bottom-bar`
 * @returns Pixels, 0 with none shown
 */
function bottomBarsReach(): number {
    const reaches = [...document.querySelectorAll(BOTTOM_BAR_SELECTOR)].map((bar) => {
        const { top, bottom, height } = bar.getBoundingClientRect();
        // Docked: shown, and standing on the window's bottom edge
        return height > 0 && bottom >= globalThis.innerHeight - 1 ? globalThis.innerHeight - top : 0;
    });
    return Math.max(0, ...reaches);
}

/** Watches the bottom bars while toasts are on screen: one that shows, hides, grows or is added moves the toasts */
let barWatch: { readonly resizes: ResizeObserver; readonly additions: MutationObserver } | undefined;

/**
 * Keep the toasts above the bars docked at the window's bottom, whatever
 * shows there while they are on screen; stop watching when none is
 * @param region - The live region
 */
function clearBottomBars(region: HTMLElement): void {
    if (visible.length === 0) {
        barWatch?.resizes.disconnect();
        barWatch?.additions.disconnect();
        barWatch = undefined;
        return;
    }
    const measure = (): void => { region.style.setProperty('--toast-clearance', `${String(bottomBarsReach())}px`); };
    const observeBars = (): void => {
        for (const bar of document.querySelectorAll(BOTTOM_BAR_SELECTOR)) { barWatch?.resizes.observe(bar); }
        measure();
    };
    if (!barWatch) {
        const additions = new MutationObserver((records) => {
            const added = records.some(record => record.type === 'attributes' || [...record.addedNodes].some(node => node instanceof Element && (node.matches(BOTTOM_BAR_SELECTOR) || node.querySelector(BOTTOM_BAR_SELECTOR) !== null)));
            if (added) { observeBars(); }
        });
        barWatch = { resizes: new ResizeObserver(measure), additions };
        additions.observe(document.body, { childList: true, subtree: true, attributeFilter: ['data-bottom-bar'] });
    }
    observeBars();
}

// A dialog that opens over toasts on screen takes them along: left behind, its backdrop would cover them
document.addEventListener(MODAL_OPENED_EVENT, () => {
    if (visible.length > 0) { placeRegion(getRegion()); }
});

function startTimer(toast: Toast): void {
    clearTimeout(toast.timer);
    // Removing a focused toast also ends its focus
    if (!visible.includes(toast)) { return; }
    toast.timer = toast.timeoutMs === undefined ? undefined : setTimeout(() => { dismiss(toast); }, toast.timeoutMs);
}

function holdTimer(toast: Toast): void {
    clearTimeout(toast.timer);
    toast.timer = undefined;
}

function dismiss(toast: Toast): void {
    holdTimer(toast);
    visible = visible.filter(other => other !== toast);
    toast.element.remove();
    // The last one gone: nothing to keep above the bottom bars
    if (visible.length === 0) { clearBottomBars(getRegion()); }
}

/**
 * Create a toast's element with its message and buttons
 * @param options - What to show
 * @returns The toast, not on screen yet
 */
function createToast(options: ToastOptions): Toast {
    const { message, action, tone = 'info' } = options;
    const element = document.createElement('div');
    element.className = `toast toast-${tone}`;
    if (tone === 'alert') { element.setAttribute('role', 'alert'); }
    const toast: Toast = { options, element, timeoutMs: toastTimeout(options.timeoutMs, TOAST.DEFAULT_TIMEOUT_MS), timer: undefined };

    const runAction = (): void => {
        dismiss(toast);
        action?.run();
    };
    renderTemplate(html`
        <p class="toast-message">${message}</p>
        ${action ? html`<button type="button" class="toast-action" @click=${runAction}>${action.label}</button>` : nothing}
        <button type="button" class="toast-close" aria-label="Dismiss" @click=${() => { dismiss(toast); }}>&times;</button>
    `, element);

    element.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') { return; }
        // Esc closes the toast, not the dialog the toast shows in
        event.preventDefault();
        event.stopPropagation();
        dismiss(toast);
    });
    element.addEventListener('pointerenter', () => { holdTimer(toast); });
    element.addEventListener('pointerleave', () => { startTimer(toast); });
    element.addEventListener('focusin', () => { holdTimer(toast); });
    element.addEventListener('focusout', () => { startTimer(toast); });
    return toast;
}

/**
 * Show a toast now
 * @param options - Message, optional action, timeout and tone
 */
export function showToastNow(options: ToastOptions): void {
    const toast = createToast(options);
    const stack = pushToast(visible, toast, TOAST.MAX_VISIBLE);
    for (const dropped of stack.dropped) { dismiss(dropped); }
    visible = stack.visible;
    const region = getRegion();
    placeRegion(region);
    region.append(toast.element);
    startTimer(toast);
}
