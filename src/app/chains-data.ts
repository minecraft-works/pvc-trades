/**
 * Trade chains of the current shop data (ADR-047): what the Chains tab
 * searches. Lazy code only (ADR-021): it pulls in the valuation.
 *
 * @module app/chains-data
 */

import type { ChainSearch } from '../dialogs/chains-panel.js';
import type { FlipDataSource } from '../favorites/flip-alerts.js';
import type { Trade } from '../types.js';
import { getChainStartItems, searchChains } from '../valuation/chains.js';
import { toBaseUnit } from '../valuation/item-identity.js';
import { getBlockOf } from '../valuation/rate-presentation.js';
import { BASE_CURRENCY } from '../valuation/valuation-model.js';
import { isHiddenTrade } from './hidden-shops-setup.js';
import { getRestoredValuation } from './restored-valuation.js';

/**
 * Set up chain searches over the current trades. Currencies count at what
 * shops pay for them in emeralds (their sell rate), so a chain's profit can
 * be cashed in.
 * @param dataLoader - The shop data
 * @param isHidden - Trades in hidden shops, left out (ADR-042)
 * @returns The search, or undefined before the first load
 */
export function getChainSearch(
    dataLoader: Pick<FlipDataSource, 'getAllTrades' | 'getPriceTables'>,
    isHidden: (trade: Readonly<Trade>) => boolean = isHiddenTrade
): ChainSearch | undefined {
    const valuation = getRestoredValuation(dataLoader.getPriceTables());
    if (!valuation) { return undefined; }
    const graph = valuation.currencies;
    // Emerald is what values are counted in, so it is always a currency worth 1
    const currencies = new Set([BASE_CURRENCY, ...graph.currencies].map(name => name.toLowerCase()));
    const isCurrency = (name: string): boolean => currencies.has(name.toLowerCase());
    const getCashValue = (name: string): number | undefined => {
        if (name.toLowerCase() === BASE_CURRENCY.toLowerCase()) { return 1; }
        return isCurrency(name) ? graph.quote(name, BASE_CURRENCY)?.sell : undefined;
    };
    const lookups = { isHidden, getCashValue, getValue: (name: string) => valuation.getValue(name) };
    const trades = dataLoader.getAllTrades();
    // Trades are priced in base units, so blocks of a currency are offered too and searched as their base
    const startItems = getChainStartItems(trades, lookups).flatMap((name) => {
        const block = getCashValue(name) === undefined ? undefined : getBlockOf(name);
        return block ? [name, block.name] : [name];
    });
    return {
        isCurrency,
        startItems,
        diamondValue: valuation.getValue('Diamond'),
        search: start => searchChains(trades, { ...lookups, start: toBaseUnit(start.name, start.amount) }),
    };
}
