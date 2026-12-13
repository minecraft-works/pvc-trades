/**
 * The flips of the current shop data, ranked by emerald value of the profit:
 * what the Flips dialog lists and what the flip alert watches (ADR-044). Lazy
 * code only (ADR-021): it pulls in the valuation.
 *
 * @module app/flips-data
 */

import type { FlipDataSource } from '../favorites/flip-alerts.js';
import { getValuationSettings } from '../stores/valuation-settings.js';
import type { Trade } from '../types.js';
import { findFlips, type Flip } from '../valuation/flips.js';
import { isHiddenTrade } from './hidden-shops-setup.js';
import { getRestoredValuation } from './restored-valuation.js';

/**
 * Profitable round trips between shops, ranked by emerald value of the profit
 * @param dataLoader - The shop data
 * @param isHidden - Trades in hidden shops, left out (ADR-042)
 * @returns Flips, best first
 */
export function getFlips(
    dataLoader: Pick<FlipDataSource, 'getAllTrades' | 'getPriceTables'>,
    isHidden: (trade: Readonly<Trade>) => boolean = isHiddenTrade
): readonly Flip[] {
    const valuation = getRestoredValuation(dataLoader.getPriceTables());
    const currencies = new Set(valuation?.currencies.currencies.map(name => name.toLowerCase()));
    return findFlips(dataLoader.getAllTrades(), {
        blockConversions: getValuationSettings().blockConversions,
        getValue: valuation ? (name: string) => valuation.getValue(name) : undefined,
        isCurrency: name => currencies.has(name.toLowerCase()),
        isHidden,
    });
}
