/**
 * Where the page was scrolled in each history entry (ADR-058 §4), put back
 * when Back or Forward returns to the entry. The page owns this instead of
 * the browser (`history.scrollRestoration = 'manual'`): the browser restores
 * an entry's place before the views have swapped what shows, so it clamps it
 * to the wrong page's height, and the place then recorded for a view is
 * wrong too, a little more at every Back and Forward.
 *
 * Every entry gets an id in its state (pushes and replacements made anywhere
 * in the page keep it, so no caller has to know), and the place is kept
 * under that id while scrolling. Going back to an entry, the place is put
 * back once its view shows, and again while what loads makes the page tall
 * enough, until the player scrolls or a moment has passed.
 *
 * @module app/scroll-memory
 */

/** Where an entry's id is kept in its state */
const ID_KEY = 'scrollEntry';
/** How long a place is put back while the page grows (what loads after the view shows) */
const RESTORE_MS = 1500;

/** The history entries' scroll places */
export interface ScrollMemory {
    /** Put back the place of the entry Back or Forward returned to; false when it has none (never scrolled, or a reload) */
    readonly restore: () => boolean;
}

/**
 * The state with an entry id
 * @param data - The state a caller gives
 * @param id - The id
 * @returns The state, with the id (an object for no state)
 */
function withId(data: unknown, id: string): object {
    return typeof data === 'object' && data !== null ? { ...data, [ID_KEY]: id } : { [ID_KEY]: id };
}

/**
 * An entry's id
 * @param state - Its state
 * @returns The id, if it has one
 */
function idOf(state: unknown): string | undefined {
    const id: unknown = typeof state === 'object' && state !== null && ID_KEY in state ? state[ID_KEY] : undefined;
    return typeof id === 'string' ? id : undefined;
}

/**
 * Take over the page's scroll places in its history: call once, before anything pushes an entry
 * @returns The memory
 */
export function createScrollMemory(): ScrollMemory {
    history.scrollRestoration = 'manual';
    const places = new Map<string, number>();
    const push = history.pushState.bind(history);
    const replace = history.replaceState.bind(history);
    let count = 0;
    const newId = (): string => `${String(Date.now())}-${String(count++)}`;

    const currentId = (): string => {
        const known = idOf(history.state);
        if (known) { return known; }
        const id = newId();
        replace(withId(history.state, id), '');
        return id;
    };
    // Every new entry gets its own id (a state copied from the entry before would carry that one's); a replaced one keeps its id
    history.pushState = (data: unknown, unused: string, url?: string | URL | null): void => {
        places.set(currentId(), globalThis.scrollY);
        push(withId(data, newId()), unused, url);
    };
    history.replaceState = (data: unknown, unused: string, url?: string | URL | null): void => {
        replace(withId(data, currentId()), unused, url);
    };

    let restoring: (() => void) | undefined;
    globalThis.addEventListener('scroll', () => { if (!restoring) { places.set(currentId(), globalThis.scrollY); } }, { passive: true });
    // From Back until the place is put back, a scroll is the page changing under it, not the player
    // (a Back no view acts on frees it again after a moment)
    globalThis.addEventListener('popstate', () => {
        if (restoring) { return; }
        const wait = (): void => { clearTimeout(timer); if (restoring === wait) { restoring = undefined; } };
        const timer = setTimeout(wait, RESTORE_MS);
        restoring = wait;
    });

    /**
     * Put a place back, again each frame while the page grows, until the player scrolls or the time is up
     * @param target - The place
     */
    const holdAt = (target: number): void => {
        restoring?.();
        const until = performance.now() + RESTORE_MS;
        let frame = 0;
        const stop = (): void => {
            cancelAnimationFrame(frame);
            for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) { globalThis.removeEventListener(type, stop); }
            if (restoring === stop) { restoring = undefined; }
        };
        restoring = stop;
        for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) { globalThis.addEventListener(type, stop, { passive: true }); }
        const step = (): void => {
            if (Math.abs(globalThis.scrollY - target) > 1) { globalThis.scrollTo(0, target); }
            if (performance.now() < until) { frame = requestAnimationFrame(step); } else { stop(); }
        };
        step();
    };

    return {
        restore: () => {
            const target = places.get(currentId());
            if (target === undefined) {
                restoring?.();
                restoring = undefined;
                return false;
            }
            holdAt(target);
            return true;
        },
    };
}
