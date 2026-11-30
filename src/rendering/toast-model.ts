/**
 * Toast notifications: the options a caller passes and the pure rules for
 * which toasts are on screen and for how long. Shown by toast.ts.
 *
 * @module rendering/toast-model
 */

/** A button on a toast */
export interface ToastAction {
    /** Button text */
    readonly label: string;
    /** Runs on click; the toast closes afterwards */
    readonly run: () => void;
}

/** What to show, see `showToast` (rendering/toast.ts) */
export interface ToastOptions {
    /** The text; shown as text, never parsed as markup */
    readonly message: string;
    /** Optional button, e.g. "Reload" or "Undo" */
    readonly action?: ToastAction;
    /** Time until the toast closes by itself (default `TOAST.DEFAULT_TIMEOUT_MS`); 0 keeps it until dismissed */
    readonly timeoutMs?: number;
    /** 'alert' is announced at once (role="alert") and stands out; default 'info' (polite) */
    readonly tone?: 'info' | 'alert';
}

/** The toasts on screen after one more was added */
export interface ToastStack<T> {
    /** Toasts to show, oldest first */
    readonly visible: readonly T[];
    /** Toasts pushed off the stack, to close */
    readonly dropped: readonly T[];
}

/**
 * Add a toast to the stack; beyond `max` the oldest ones make room.
 * @param visible - Toasts on screen, oldest first
 * @param toast - The new toast
 * @param max - Most toasts on screen at once (at least 1)
 * @returns The new stack and the toasts that no longer fit
 */
export function pushToast<T>(visible: readonly T[], toast: T, max: number): ToastStack<T> {
    const all = [...visible, toast];
    const excess = Math.max(0, all.length - Math.max(1, max));
    return { visible: all.slice(excess), dropped: all.slice(0, excess) };
}

/**
 * How long a toast stays up
 * @param timeoutMs - The caller's timeout, if any
 * @param defaultMs - Timeout when the caller set none
 * @returns Milliseconds until it closes, or undefined to keep it until dismissed
 */
export function toastTimeout(timeoutMs: number | undefined, defaultMs: number): number | undefined {
    const timeout = timeoutMs ?? defaultMs;
    return timeout > 0 && Number.isFinite(timeout) ? timeout : undefined;
}
