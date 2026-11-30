/**
 * The vitals waiting to be reported. `web-vitals` reports CLS and INP again
 * every time the page is hidden, but a page view is reported once: a vital that
 * was handed out is not handed out again, until the page is restored from the
 * back/forward cache (a new page view, with new values).
 *
 * @module telemetry/vitals-queue
 */

import type { VitalEvent, VitalName } from './batch.js';

/** Collects vitals and hands each out once per page view */
export interface VitalsQueue {
    /** Take note of a measured vital (the latest value of a name wins) */
    readonly record: (vital: VitalEvent, navigationType: string) => void;
    /** The vitals not handed out yet; they are not handed out again */
    readonly take: () => VitalEvent[];
}

/**
 * Create an empty queue.
 * @returns The queue
 */
export function createVitalsQueue(): VitalsQueue {
    const pending = new Map<VitalName, VitalEvent>();
    const sent = new Set<VitalName>();
    return {
        record: (vital, navigationType) => {
            if (navigationType === 'back-forward-cache') { sent.delete(vital.n); }
            if (!sent.has(vital.n)) { pending.set(vital.n, vital); }
        },
        take: () => {
            const vitals = [...pending.values()];
            for (const { n } of vitals) { sent.add(n); }
            pending.clear();
            return vitals;
        },
    };
}
