/**
 * A modal that is a history entry (ADR-058 §4, ADR-063): a step the player
 * takes into a modal (a map opened from the cart, a picture opened large) is
 * one entry, and the entry owns the modal. Back past the entry closes it,
 * Back or Forward to it opens it again, as the entry says; the player's
 * close (its ✕, Escape, the backdrop) goes Back, so the entry ends with the
 * modal and nothing is left for the next Back to undo. A modal opened with
 * a step that already made its entry (a view shown for it) joins that entry:
 * one Back, or one Escape, undoes both.
 *
 * The entry holds what the modal shows next to the state of the entry it
 * follows (a view's entry keeps working under it), written and read by the
 * modal's own pure functions.
 *
 * @module app/modal-history
 */

/** How a modal is kept in history entries, and shown */
export interface ModalHistorySpec<T> {
    /** What an entry says the modal shows; undefined for an entry without it */
    readonly read: (state: unknown) => T | undefined;
    /** The state of an entry that shows it: the given entry's state, with it */
    readonly write: (state: unknown, value: T) => object;
    /** Show it as an entry says (opened, Back or Forward to its entry, a reload on it); shown already, it shows that */
    readonly show: (value: T) => void;
    /** Close it, without going anywhere in history (Back past its entry) */
    readonly hide: () => void;
}

/** A modal's history entries */
export interface ModalHistory<T> {
    /** Show it with an entry of its own; `joined`, in the entry the step that shows it just made */
    readonly open: (value: T, joined?: boolean) => void;
    /** What it shows changed without a step (the viewer's ‹ ›): its entry says so too, for Forward */
    readonly note: (value: T) => void;
    /** The player closes it (✕, Escape, the backdrop): Back, when the entry is its own; else it just closes */
    readonly dismiss: () => void;
    /** Show what the entry shown now says (a reload keeps its state): call once its code is in */
    readonly resume: () => void;
}

/**
 * Keep a modal in history entries: call once (it listens to Back and Forward from then on)
 * @param spec - How its entries are read and written, and how it shows and closes
 * @returns Its entries
 */
export function createModalHistory<T>(spec: ModalHistorySpec<T>): ModalHistory<T> {
    // Between the player's close and the Back it starts: a second Escape must not go Back again
    let leaving = false;
    globalThis.addEventListener('popstate', () => {
        leaving = false;
        const value = spec.read(history.state);
        if (value === undefined) { spec.hide(); } else { spec.show(value); }
    });
    return {
        open: (value, joined = false) => {
            const state = spec.write(history.state, value);
            if (joined) {
                history.replaceState(state, '', globalThis.location.href);
            } else {
                history.pushState(state, '', globalThis.location.href);
            }
            spec.show(value);
        },
        note: (value) => {
            if (spec.read(history.state) === undefined) { return; }
            history.replaceState(spec.write(history.state, value), '', globalThis.location.href);
        },
        dismiss: () => {
            if (leaving) { return; }
            if (spec.read(history.state) === undefined) {
                spec.hide();
                return;
            }
            leaving = true;
            history.back();
        },
        resume: () => {
            const value = spec.read(history.state);
            if (value !== undefined) { spec.show(value); }
        },
    };
}
