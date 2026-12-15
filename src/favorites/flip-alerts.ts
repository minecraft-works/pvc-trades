/**
 * Flip alert (ADR-044), pure part: the best flips the alert watches, what
 * changed in them between two data loads, and how that is announced.
 *
 * @module favorites/flip-alerts
 */

import { ALERTS } from '../constants/thresholds.js';
import { isAbsoluteUrl } from '../guards.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { groupFlips } from '../valuation/flip-groups.js';
import { formatFlipProfit } from '../valuation/flip-story.js';
import type { Flip } from '../valuation/flips.js';
import type { PriceTables } from '../valuation/valuation-model.js';
import type { HiddenRefreshTarget } from './hidden-refresh.js';
import { type AlertText, truncate } from './price-alerts.js';

/** The shop data the flip alert checks, and the refresh it keeps going while hidden (the data loader) */
export interface FlipDataSource extends HiddenRefreshTarget {
    /** All trades */
    readonly getAllTrades: () => readonly Trade[];
    /** The prices the flips are ranked by, once loaded */
    readonly getPriceTables: () => PriceTables | undefined;
    /** Settles once the data shown is current (not the service worker's stored copy) */
    readonly whenFresh: () => Promise<void>;
}

/** What the flip alert needs of the app */
export interface FlipAlertContext {
    readonly dataLoader: FlipDataSource;
    /** Open the Flips dialog */
    readonly openFlips: () => void;
}

/** A flip in the watched best flips: its identity, and how it reads in an alert */
export interface TopFlip {
    readonly key: string;
    /** e.g. 'Iron ingot +10 Emerald' */
    readonly label: string;
}

/** What changed in the best flips */
export interface TopFlipChange {
    /** Flips that came into the best flips */
    readonly added: readonly TopFlip[];
    /** Flips that left them (sold out, no longer profitable, hidden, or pushed out by a better one) */
    readonly removed: readonly TopFlip[];
}

/** Query parameter that marks the page a flip notification opens: the Flips dialog */
const FLIPS_URL_PARAM = 'flips';

/**
 * The best flips an alert watches, counted as the Flips dialog's cards: the
 * same deal at several pairs of places is one (valuation/flip-groups.ts), so
 * those pairs selling out or reshuffling is no change. Each is named as its
 * card heads it: item and profit.
 * @param flips - All flips, best first
 * @param blockConversions - Block conversions (valuation settings)
 * @param count - How many to watch
 * @returns The first `count` flip groups with different identities
 */
export function selectTopFlips(
    flips: readonly Flip[],
    blockConversions: Readonly<BlockConversions>,
    count: number = ALERTS.FLIP_TOP_COUNT
): readonly TopFlip[] {
    const top = new Map<string, TopFlip>();
    for (const group of groupFlips(flips, blockConversions)) {
        if (top.size >= count) { break; }
        if (!top.has(group.identity)) {
            top.set(group.identity, { key: group.identity, label: `${group.story.item} ${formatFlipProfit(group.story)}` });
        }
    }
    return [...top.values()];
}

/**
 * What was added to or removed from the best flips. A flip that only moved
 * within them is no change.
 * @param previous - The best flips at the last check
 * @param current - The best flips now
 * @returns The flips that entered and the ones that left
 *
 * @example
 * diffTopFlips([a, b, c], [b, a, d]) // { added: [d], removed: [c] }
 * diffTopFlips([a, b, c], [c, b, a]) // { added: [], removed: [] }
 */
export function diffTopFlips(previous: readonly TopFlip[], current: readonly TopFlip[]): TopFlipChange {
    const before = new Set(previous.map(flip => flip.key));
    const now = new Set(current.map(flip => flip.key));
    return {
        added: current.filter(flip => !before.has(flip.key)),
        removed: previous.filter(flip => !now.has(flip.key)),
    };
}

/**
 * The text announcing a change in the best flips
 * @param change - Added and removed flips (at least one of them)
 * @returns Toast message and notification title/body, each at most `ALERTS.MAX_TEXT_CHARS` long
 *
 * @example
 * describeTopFlipChange({ added: [iron], removed: [gold] }).message
 * // '🔔 Top 3 flips changed. New: Iron ingot +10 Emerald. Gone: Gold ingot +8 Emerald'
 */
export function describeTopFlipChange(change: TopFlipChange): AlertText {
    const parts: string[] = [];
    if (change.added.length > 0) { parts.push(`New: ${change.added.map(flip => flip.label).join(', ')}`); }
    if (change.removed.length > 0) { parts.push(`Gone: ${change.removed.map(flip => flip.label).join(', ')}`); }
    const title = `Top ${ALERTS.FLIP_TOP_COUNT} flips changed`;
    return {
        title,
        message: truncate(`🔔 ${title}. ${parts.join('. ')}`),
        body: truncate(parts.join('. ')),
    };
}

/**
 * The page a flip notification opens: the app, marked to open the Flips dialog
 * @param appUrl - The app's absolute URL
 * @returns The URL to put in the notification
 */
export function flipsAlertUrl(appUrl: string): string {
    const url = new URL(appUrl);
    url.searchParams.set(FLIPS_URL_PARAM, '1');
    return url.href;
}

/**
 * Whether a notification click asks for the Flips dialog rather than a search
 * @param url - Absolute URL from a service worker message
 * @returns True for a URL made by {@link flipsAlertUrl}
 */
export function isFlipsAlertUrl(url: string): boolean {
    return isAbsoluteUrl(url) && new URL(url).searchParams.has(FLIPS_URL_PARAM);
}
