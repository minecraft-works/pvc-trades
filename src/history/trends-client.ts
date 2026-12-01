/**
 * Trends Client
 *
 * Fetches the 7-day trend of every pair from the history Worker's `/trends`
 * (ADR-029) and turns each into the arrow a trade row shows. Loaded on
 * demand after the first data load (app/price-trends.ts), so it stays out of
 * the initial bundle.
 *
 * @module history/trends-client
 */

import { z } from 'zod/mini';

import { PRICE_TRENDS } from '../constants.js';
import type { RowTrend } from '../types.js';

/** Response of `GET /trends`: change in percent per `"<item>|<currency>"` */
const TrendsSchema = z.looseObject({
    trends: z.record(z.string(), z.number()),
});

const ARROWS = { up: '▲', down: '▼', flat: '▶' } as const;

/**
 * The arrow for a pair's change, read the same way as the trend in the trade
 * details (`trendOf()`): flat below {@link PRICE_TRENDS.FLAT_PCT}, the
 * percentage rounded to a whole number
 * @param changePct - Change in percent, positive when the price went up
 * @returns Direction, arrow and label
 *
 * @example
 * toRowTrend(-12.3) // { direction: 'down', arrow: '▼', label: 'Price down 12 % in 7 days – show price history' }
 */
export function toRowTrend(changePct: number): RowTrend {
    const days = `${String(PRICE_TRENDS.DAYS)} days`;
    if (Math.abs(changePct) < PRICE_TRENDS.FLAT_PCT) {
        return { direction: 'flat', arrow: ARROWS.flat, label: `Price steady over ${days} – show price history` };
    }
    const direction = changePct > 0 ? 'up' : 'down';
    const label = `Price ${direction} ${String(Math.round(Math.abs(changePct)))} % in ${days} – show price history`;
    return { direction, label, arrow: ARROWS[direction] };
}

/**
 * Fetch the trends of all pairs
 * @param baseUrl - Base URL of the history Worker (`historyUrl` in config.json)
 * @param send - Fetch, injected for tests
 * @returns Trend per pair key (`getPairKey()`), or undefined when the Worker is unreachable, fails or answers nonsense
 */
export async function fetchTrends(baseUrl: string, send: typeof fetch = fetch): Promise<ReadonlyMap<string, RowTrend> | undefined> {
    try {
        const response = await send(new URL('trends', baseUrl).href);
        if (!response.ok) { return undefined; }
        const parsed = TrendsSchema.safeParse(await response.json());
        if (!parsed.success) { return undefined; }
        return new Map(Object.entries(parsed.data.trends).map(([key, changePct]) => [key, toRowTrend(changePct)]));
    } catch {
        return undefined;
    }
}
