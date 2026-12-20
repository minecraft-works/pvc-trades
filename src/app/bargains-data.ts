/**
 * The bargains of the current shop data (ADR-059): what the Opportunities
 * dialog's Bargains tab lists. Lazy code only (ADR-021): it pulls in the
 * valuation.
 *
 * @module app/bargains-data
 */

import type { BargainList } from '../dialogs/bargains-panel.js';
import type { FlipDataSource } from '../favorites/flip-alerts.js';
import { getValuationSettings } from '../stores/valuation-settings.js';
import type { Trade } from '../types.js';
import { findBargains } from '../valuation/bargains.js';
import { BASE_CURRENCY } from '../valuation/valuation-model.js';
import { isHiddenTrade } from './hidden-shops-setup.js';
import { getRestoredValuation } from './restored-valuation.js';

/**
 * Offers of expensive items and currencies far below what the other owners ask
 * @param dataLoader - The shop data
 * @param isHidden - Trades in hidden shops, left out (ADR-042)
 * @returns The bargains, the most saved first, or undefined before the first load or without a diamond price
 */
export function getBargains(
    dataLoader: Pick<FlipDataSource, 'getAllTrades' | 'getPriceTables'>,
    isHidden: (trade: Readonly<Trade>) => boolean = isHiddenTrade
): BargainList | undefined {
    const valuation = getRestoredValuation(dataLoader.getPriceTables());
    const diamondValue = valuation?.getValue('Diamond');
    if (!valuation || diamondValue === undefined) { return undefined; }
    const currencies = new Set([BASE_CURRENCY, ...valuation.currencies.currencies].map(name => name.toLowerCase()));
    const bargains = findBargains(dataLoader.getAllTrades(), {
        blockConversions: getValuationSettings().blockConversions,
        getValue: name => valuation.getValue(name),
        isCurrency: name => currencies.has(name.toLowerCase()),
        diamondValue,
        isHidden,
    });
    return { bargains, diamondValue };
}
