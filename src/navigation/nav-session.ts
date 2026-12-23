/**
 * One navigation's own state (ADR-065 §5): what a navigation learns while it
 * runs (the shop whose list showed, the stop being reached and the stops
 * held, where the route was planned from, what the game mod said) lives in
 * its session, made new when navigation starts and ended at End route. A
 * module keeps such state in a part of the session ({@link sessionPart}), and
 * runs its timers through {@link sessionTimeout}: the next navigation starts
 * with none of it, and no timer of the last one fires into it.
 *
 * @module navigation/nav-session
 */

import type { GameReport } from '../map/player-schema.js';

/** The state of one navigation, from its start to its end */
export interface NavSession {
    /** Aborted when this navigation ends: its timers stop, and what it showed goes */
    readonly signal: AbortSignal;
    /** What the game mod says about the player besides the position; undefined while the map server's position is shown */
    game: GameReport | undefined;
    /** End this navigation (once) */
    readonly end: () => void;
}

/**
 * A new navigation's session, with nothing learned yet
 * @returns The session
 */
export function createNavSession(): NavSession {
    const controller = new AbortController();
    return { signal: controller.signal, game: undefined, end: () => { controller.abort(); } };
}

/**
 * A module's own part of each session: made the first time a session asks for
 * it, so every navigation starts with a new one
 * @param create - Makes the part as a navigation starts it
 * @returns The part of a session
 */
export function sessionPart<T extends object>(create: () => T): (session: NavSession) => T {
    const parts = new WeakMap<NavSession, T>();
    return (session) => {
        const known = parts.get(session);
        if (known) { return known; }
        const part = create();
        parts.set(session, part);
        return part;
    };
}

/**
 * Run something later within a session: never after the session ended
 * @param session - The navigation's session
 * @param run - What to run
 * @param delayMs - When, in milliseconds
 * @returns Cancels it
 */
export function sessionTimeout(session: NavSession, run: () => void, delayMs: number): () => void {
    if (session.signal.aborted) { return () => { /* ended: nothing runs */ }; }
    const cancel = (): void => {
        clearTimeout(timer);
        session.signal.removeEventListener('abort', cancel);
    };
    const timer = setTimeout(() => {
        session.signal.removeEventListener('abort', cancel);
        run();
    }, delayMs);
    session.signal.addEventListener('abort', cancel);
    return cancel;
}
