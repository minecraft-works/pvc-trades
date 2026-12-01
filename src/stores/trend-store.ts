/**
 * Trend Store
 *
 * The hourly price trend per pair (ADR-029), as the trade rows show it, and
 * the snapshot it is from. Filled by app/history-updates.ts from the history
 * Worker's `/trends`; empty until then, without a history Worker, or after
 * the trends got too old, so rows show no arrows.
 *
 * @module stores/trend-store
 */

import type { RowTrend } from '../types.js';

/** Holds the trend arrows per pair key (`getPairKey()`) */
class TrendStore {
    private trends: ReadonlyMap<string, RowTrend> = new Map();

    /** Snapshot time of the trends (unix seconds), undefined without any */
    snapshot: number | undefined;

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
     * @param snapshot - Their snapshot time, unix seconds; undefined when clearing
     */
    set(trends: ReadonlyMap<string, RowTrend>, snapshot: number | undefined): void {
        this.trends = trends;
        this.snapshot = snapshot;
    }
}

/** Singleton trend store */
export const trendStore = new TrendStore();
