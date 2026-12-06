/**
 * Work that waits for a lazily loaded module (ADR-021) behind something the
 * user is looking at: a failed load is told once in a toast, and the next
 * use tries again.
 *
 * @module app/lazy-feature
 */

import { toastLoadFailure } from '../rendering/toast.js';
import type { LoadedOnce } from './load-once.js';

/**
 * Run work with a lazy module once it is in
 * @param loader - The module's loader
 * @param feature - What fails to load, for the toast, e.g. "the search menu"
 * @returns Runs work at once when the module is in, otherwise after the load
 */
export function createReportingUse<T>(loader: LoadedOnce<T>, feature: string): (work: (value: T) => void) => void {
    let waiting: ((value: T) => void)[] | undefined;
    return (work) => {
        const value = loader.loaded();
        if (value !== undefined) {
            work(value);
            return;
        }
        if (waiting) {
            waiting.push(work);
            return;
        }
        const queue = [work];
        waiting = queue;
        loader.use((loaded) => {
            waiting = undefined;
            for (const run of queue) { run(loaded); }
        }, (error) => {
            waiting = undefined;
            toastLoadFailure(feature)(error);
        });
    };
}
