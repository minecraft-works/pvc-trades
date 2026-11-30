/**
 * Price alerts already announced (ADR-030), kept in localStorage so an
 * offer alerts once across visits. Loaded only with the price alerts chunk.
 *
 * @module stores/alert-seen-store
 */

import { z } from 'zod/mini';

import { STORAGE_KEYS } from '../constants.js';

/** Alert keys already announced, persisted between visits */
export interface AlertSeenState {
    /** When the last check ran */
    readonly checkedAt?: number | undefined;
    /** Alert key → last check time at which it matched */
    readonly seen: ReadonlyMap<string, number>;
}

/** Nothing announced yet */
const EMPTY_ALERT_SEEN: AlertSeenState = { seen: new Map() };

const AlertSeenSchema = z.object({
    // Version of this format; z.literal would add to the initial bundle (zod's code is shared)
    v: z.number(),
    checkedAt: z.optional(z.number()),
    seen: z.array(z.tuple([z.string(), z.number()])),
});

/** Reads and writes the announced alert keys */
export class AlertSeenStore {
    /**
     * The saved state; nothing announced if missing or unreadable
     * @returns Announced keys and the last check time
     */
    load(): AlertSeenState {
        try {
            const parsed = AlertSeenSchema.safeParse(JSON.parse(localStorage.getItem(STORAGE_KEYS.ALERTS_SEEN) ?? 'null'));
            return parsed.success && parsed.data.v === 1
                ? { checkedAt: parsed.data.checkedAt, seen: new Map(parsed.data.seen) }
                : EMPTY_ALERT_SEEN;
        } catch {
            return EMPTY_ALERT_SEEN;
        }
    }

    /**
     * Save the state; when storage is full or unavailable alerts may repeat
     * @param state - Announced keys and the last check time
     */
    save(state: AlertSeenState): void {
        try {
            localStorage.setItem(STORAGE_KEYS.ALERTS_SEEN, JSON.stringify({ v: 1, checkedAt: state.checkedAt, seen: [...state.seen] }));
        } catch {
            // Storage full or unavailable
        }
    }
}

/** Singleton alert seen store */
export const alertSeenStore = new AlertSeenStore();
