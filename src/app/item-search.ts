/**
 * Searches made from outside the search fields: all trades of one shop (the
 * map, Flips) and one item by its exact name (the row menu).
 *
 * @module app/item-search
 */

import { DIALOG_IDS } from '../constants/selectors.js';
import type { UrlSearchState } from '../quick-search/url-sync.js';
import { toExactQuery } from '../search/query.js';
import { EMPTY_SCOPE, type SearchSide } from '../search/scope.js';
import type { ShopFilter } from '../search/shop-filter.js';
import { createTradeFilter } from '../search/trade-filter.js';
import { searchScopeStore } from '../stores/index.js';
import type { App, QuickSearch } from './app.js';

/** Put search terms and the search scope into the search UI, and re-run the search if asked */
export type ApplySearchState = (state: UrlSearchState, runSearch: boolean) => void;

/**
 * Create the searches made from outside the search fields
 * @param app - The app's handlers
 * @param applySearchState - Puts a search into the fields
 * @returns The searches
 */
export function createItemSearch(app: App, applySearchState: ApplySearchState): Pick<QuickSearch, 'showShopTrades' | 'searchItem' | 'hasItemTrades'> {
    return {
        // Clears the search terms, lenses and filters and sets the shop filter
        showShopTrades: (filter: ShopFilter) => {
            // Leaving the map for the results, not returning to the cart
            app.mapOpenedFromCart = false;
            // A flip's shop opens the map over the Flips dialog
            document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.FLIPS}`)?.close();
            applySearchState({ buy: '', pay: '', scope: { ...EMPTY_SCOPE, shop: filter } }, true);
            // After the search: if the URL changed, the modal's entry is below it and
            // closeModal() only hides the dialog; if already on this shop's trades, it
            // pops the modal's entry so a later Back doesn't re-open it
            app.shopMapDialog.closeModal();
        },
        // Lenses, biomes, the shop and the price change would hide the item's other trades, so only the filters stay
        searchItem: (side: SearchSide, name: string) => {
            const query = toExactQuery(name);
            const scope = { ...EMPTY_SCOPE, filters: searchScopeStore.get().filters };
            applySearchState({ buy: side === 'buy' ? query : '', pay: side === 'pay' ? query : '', scope }, true);
        },
        hasItemTrades: (side: SearchSide, name: string) => {
            const query = toExactQuery(name);
            const filter = createTradeFilter(side === 'buy' ? query : '', side === 'pay' ? query : '');
            return app.dataLoader.getAllTrades().some(trade => filter(trade) !== undefined);
        },
    };
}
