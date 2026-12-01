/**
 * Trend Store
 *
 * The 7-day price trend per pair (ADR-029), as the trade rows show it. Filled
 * by app/price-trends.ts from the history Worker's `/trends`; empty until
 * then, or when no history is configured, so rows show no arrows.
 *
 * @module stores/trend-store
 */

import type { RowTrend } from '../types.js';

/** Holds the trend arrows per pair key (`getPairKey()`) */
class TrendStore {
    private trends: ReadonlyMap<string, RowTrend> = new Map();

    /**
     * Whether there are no trends (yet)
     * @returns True until trends have arrived
     */
    get isEmpty(): boolean {
        return this.trends.size === 0;
    }

    /**
     * The trend of a pair
     * @param pairKey - `"<item>|<currency>"`, lowercase
     * @returns The trend, or undefined when the pair has none
     */
    get(pairKey: string): RowTrend | undefined {
        return this.trends.get(pairKey);
    }

    /**
     * Replace all trends
     * @param trends - Trend per pair key
     */
    set(trends: ReadonlyMap<string, RowTrend>): void {
        this.trends = trends;
    }
}

/** Singleton trend store */
export const trendStore = new TrendStore();
