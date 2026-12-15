/**
 * Why a search found nothing (pure): the hints under an empty result list
 * when the lenses and biomes, the hidden shops (ADR-042) or the price change
 * filter (ADR-023 §7) hide what would match, each with its way out.
 *
 * @module search/empty-results-hints
 */

import type { PriceWindow } from '../history/price-trend.js';
import { describeNoPriceChanges, explainNoPriceChanges } from './price-change.js';
import { formatAvailableFrom, type TrendHistory, windowAvailableFrom } from './price-window-availability.js';
import { getExcludedLensLabels, getItemScopeLabels, type SearchScope } from './scope.js';

/** Explains an empty result list and offers a way out, e.g. "4 matching trades outside Redstone" */
export interface EmptyResultsHint {
    readonly message: string;
    /** The way out, e.g. "Show all"; none while the reason may still go away by itself (data loading) */
    readonly action?: { readonly label: string; readonly run: () => void };
}

/** What the price change hint knows of the trends (the trend store) */
export interface TrendsStatus {
    /** The history the trends come from, once known */
    readonly history: TrendHistory | undefined;
    /** The history Worker has answered (or failed) */
    readonly settled: boolean;
    /** Whether there are trends for a window */
    has: (window: PriceWindow) => boolean;
}

/** The trends, and what to do about the price change filter */
export interface PriceChangeHintContext {
    readonly trends: TrendsStatus;
    /** A history Worker is configured (`historyUrl`) */
    readonly historyConfigured: boolean;
    /** Current time (epoch ms) */
    readonly now: number;
    /** Remove the price change filter */
    readonly removeFilter: () => void;
}

/**
 * A count of matching trades, for the empty-results hints
 * @param count - Trades
 * @returns e.g. "1 matching trade" or "1,234 matching trades"
 */
function countTrades(count: number): string {
    return count === 1 ? '1 matching trade' : `${count.toLocaleString()} matching trades`;
}

/**
 * The hint when only the lenses and biomes (or the excluded lenses) hide matching trades
 * @param outsideCount - Trades that match everything but the lenses and biomes
 * @param scope - Current search scope
 * @param showAll - Remove the lenses and biomes
 * @returns Hint, or undefined when nothing is hidden by a lens or biome
 */
export function buildLensHint(outsideCount: number, scope: SearchScope, showAll: () => void): EmptyResultsHint | undefined {
    const names = getItemScopeLabels(scope);
    const excluded = getExcludedLensLabels(scope);
    if (outsideCount === 0 || names.length + excluded.length === 0) { return undefined; }
    const where = [
        ...(names.length > 0 ? [`outside ${names.join(' and ')}`] : []),
        ...(excluded.length > 0 ? [`in ${excluded.join(' and ')}`] : []),
    ].join(' or ');
    return { message: `${countTrades(outsideCount)} ${where}`, action: { label: 'Show all', run: showAll } };
}

/**
 * The hint when only hidden shops and owners hold matching trades
 * @param hiddenCount - Matching trades in hidden shops
 * @param showHidden - Open the list of hidden shops and owners
 * @returns Hint, or undefined when none are hidden
 */
export function buildHiddenHint(hiddenCount: number, showHidden: () => void): EmptyResultsHint | undefined {
    if (hiddenCount === 0) { return undefined; }
    return { message: `${countTrades(hiddenCount)} in shops you hid`, action: { label: 'Hidden shops', run: showHidden } };
}

/**
 * Why nothing is found, when it is not the lenses and biomes: the price
 * change filter is on but its window has no trends, either not yet (the
 * history Worker has not answered, or the history is younger than the
 * window) or not at all (no history Worker, it failed, or nothing moved)
 * @param scope - Current search scope
 * @param lensHint - The lens hint, which goes first
 * @param context - The trends, the time and the way out
 * @returns Hint, or undefined
 */
export function buildPriceChangeHint(scope: SearchScope, lensHint: EmptyResultsHint | undefined, context: PriceChangeHintContext): EmptyResultsHint | undefined {
    if (lensHint || !scope.priceChange) { return lensHint; }
    const { window } = scope.priceChange;
    const { history } = context.trends;
    const availableFrom = windowAvailableFrom(history, window);
    const reason = explainNoPriceChanges({
        availableFrom,
        pending: context.historyConfigured && !context.trends.settled,
        hasWindow: context.trends.has(window),
        historyKnown: history !== undefined,
    });
    if (!reason) { return undefined; }
    const when = availableFrom === undefined ? undefined : formatAvailableFrom(availableFrom, { now: context.now });
    const message = describeNoPriceChanges(reason, window, when);
    return reason === 'loading' ? { message } : { message, action: { label: 'Remove filter', run: context.removeFilter } };
}
