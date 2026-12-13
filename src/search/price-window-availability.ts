/**
 * From when a window of the price change filter has data (ADR-023 §7): the
 * history Worker records prices hourly and says when its history started
 * (`since`, ADR-029), so a window is usable once the history is as long as the
 * window. Pure helpers for that check and for naming the time it becomes usable.
 *
 * @module search/price-window-availability
 */

import { PRICE_TRENDS } from '../constants/thresholds.js';
import type { PriceWindow } from '../history/price-trend.js';

const MS_PER_SECOND = 1000;
const MS_PER_DAY = 86_400_000;

/** How long the current price history is, as the trends say */
export interface TrendHistory {
    /** First snapshot of the history, unix seconds */
    readonly since: number;
    /** Latest snapshot, unix seconds */
    readonly to: number;
}

/** Options of {@link formatAvailableFrom}; the time zone is for tests */
export interface AvailableFromOptions {
    /** Current time (epoch ms) */
    readonly now: number;
    /** Locale of the time and date (default: the browser's) */
    readonly locale?: string | undefined;
    /** IANA time zone (default: the browser's) */
    readonly timeZone?: string | undefined;
}

/**
 * When a window gets data: its length after the history started. The last
 * hour needs a second snapshot, the longer windows a snapshot that old.
 * @param history - The history's start and latest snapshot; undefined while unknown (trends not loaded, or from a Worker that does not say), which counts as available
 * @param window - Window
 * @returns Unix seconds it is available from, or undefined when it is available (or unknown)
 */
export function windowAvailableFrom(history: TrendHistory | undefined, window: PriceWindow): number | undefined {
    if (!history) { return undefined; }
    const from = history.since + PRICE_TRENDS.WINDOW_SECONDS[window];
    return from > history.to ? from : undefined;
}

/**
 * A moment in the user's words: "from today 18:00", "from tomorrow 06:00", or
 * "from 9 Dec" a few days out; "soon" when it is due already (the snapshot
 * that makes it so is late)
 * @param at - Unix seconds
 * @param options - Current time, locale and time zone
 * @returns The phrase
 */
export function formatAvailableFrom(at: number, options: AvailableFromOptions): string {
    const { now, locale, timeZone } = options;
    const time = at * MS_PER_SECOND;
    if (time <= now) { return 'soon'; }
    // Calendar days in the user's time zone (en-CA reads yyyy-mm-dd), as UTC dates so a daylight-saving change does not shift them
    const day = (ms: number): number => new Date(new Date(ms).toLocaleDateString('en-CA', { timeZone })).getTime();
    const days = Math.round((day(time) - day(now)) / MS_PER_DAY);
    if (days > 1) { return `from ${new Date(time).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone })}`; }
    const clock = new Date(time).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone });
    return `from ${days === 1 ? 'tomorrow' : 'today'} ${clock}`;
}
