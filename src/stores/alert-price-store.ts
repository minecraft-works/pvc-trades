/**
 * Reference prices of the watchlist drop alerts (ADR-035): per watched item
 * and currency, the lowest cheapest price seen, kept in localStorage so a
 * drop is measured across visits and tabs. Loaded only with the price alerts chunk.
 *
 * @module stores/alert-price-store
 */

import { z } from 'zod/mini';

import { STORAGE_KEYS } from '../constants.js';

/** The price a pair's next cheapest offer is compared with */
export interface ReferencePrice {
    /** Price per unit, in base units of the currency */
    readonly price: number;
    /** Last check (ms) at which an offer was at or below this price */
    readonly seenAt: number;
}

/** Reference prices, persisted between visits */
export interface AlertPriceState {
    /** When the last check ran */
    readonly checkedAt?: number | undefined;
    /** Pair key (`getPairKey()`) → reference price */
    readonly prices: ReadonlyMap<string, ReferencePrice>;
}

/** No prices seen yet */
const EMPTY_ALERT_PRICES: AlertPriceState = { prices: new Map() };

const AlertPriceSchema = z.object({
    // Version of this format; z.literal would add to the initial bundle (zod's code is shared)
    v: z.number(),
    checkedAt: z.optional(z.number()),
    prices: z.array(z.tuple([z.string(), z.number().check(z.positive()), z.number()])),
});

/** Reads and writes the reference prices */
export class AlertPriceStore {
    /**
     * The saved state; no prices if missing or unreadable
     * @returns Reference prices and the last check time
     */
    load(): AlertPriceState {
        try {
            const parsed = AlertPriceSchema.safeParse(JSON.parse(localStorage.getItem(STORAGE_KEYS.ALERT_PRICES) ?? 'null'));
            return parsed.success && parsed.data.v === 1
                ? { checkedAt: parsed.data.checkedAt, prices: new Map(parsed.data.prices.map(([key, price, seenAt]) => [key, { price, seenAt }])) }
                : EMPTY_ALERT_PRICES;
        } catch {
            return EMPTY_ALERT_PRICES;
        }
    }

    /**
     * Save the state; when storage is full or unavailable drops may be missed or repeated
     * @param state - Reference prices and the last check time
     */
    save(state: AlertPriceState): void {
        const prices = [...state.prices].map(([key, { price, seenAt }]) => [key, price, seenAt]);
        try {
            localStorage.setItem(STORAGE_KEYS.ALERT_PRICES, JSON.stringify({ v: 1, checkedAt: state.checkedAt, prices }));
        } catch {
            // Storage full or unavailable
        }
    }
}

/** Singleton alert price store */
export const alertPriceStore = new AlertPriceStore();
