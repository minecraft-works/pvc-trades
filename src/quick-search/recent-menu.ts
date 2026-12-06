/**
 * Recent searches in the search field menus: a "Recent" row of pills at the
 * top of the Buying and Paying menus, each restoring a search made earlier
 * (its terms and pills); Delete or its ✕ forgets it, and the row is left out
 * while there is none. Loaded on demand (ADR-021) by
 * app/recent-searches-setup.ts, which also tells it when a search was made
 * and keeps the rows of an open menu as they were when it opened.
 *
 * Typing is not searching, so a search is only kept once it was made:
 * - Enter in a search field;
 * - a pick that makes the search (an item name, a shop, a biome, a recent
 *   search; categories and filters, picked in place, wait for one of these);
 * - a click in the results (opening a row's map or menu, the cart button,
 *   the watchlist star; Enter and + on a focused row click it too);
 * - or the search shows results and stays unchanged for a few seconds.
 * The pure rules (equal searches, refinements, the cap) are in
 * search/recent-searches.ts.
 *
 * @module quick-search/recent-menu
 */

import { RECENT_SEARCHES } from '../constants.js';
import { describeRecentSearch, isEmptySearch, readRecentQuery, type SearchState, toRecentQuery } from '../search/recent-searches.js';
import { recentSearchesStore } from '../stores/recent-searches-store.js';
import type { RecentRow } from './menu-model.js';

/** Dependencies from the host module */
export interface RecentMenuDeps {
    /** The search in the fields and pills now */
    readonly getState: () => SearchState;
    /** Put a search into the fields and pills, and run it */
    readonly restore: (state: SearchState) => void;
}

/** Public API */
export interface RecentMenu {
    /** A row per recent search, newest first */
    readonly getRows: () => readonly RecentRow[];
    /** Keep a search that was made */
    readonly record: (state: SearchState) => void;
    /** A search ran (after each search): one that shows results and stays is kept after a few seconds */
    readonly searched: (state: SearchState, resultCount: number) => void;
}

/**
 * Create the recent searches of the field menus
 * @param deps - Search state and menus
 * @returns The recent menu handler
 */
export function createRecentMenu(deps: RecentMenuDeps): RecentMenu {
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    // The search the settle timer waits on (or kept); undefined while the search shows nothing
    let settlingQuery: string | undefined;

    function getRows(): readonly RecentRow[] {
        const rows: RecentRow[] = [];
        for (const { query } of recentSearchesStore.get()) {
            const state = readRecentQuery(query);
            // A category or filter that no longer exists leaves nothing to restore
            if (isEmptySearch(state)) { continue; }
            const { label, spoken } = describeRecentSearch(state);
            rows.push({
                label, spoken, kind: 'recent', id: query,
                restore: () => { deps.restore(state); },
                forget: () => { recentSearchesStore.forget(query); },
            });
        }
        return rows;
    }

    function searched(state: SearchState, resultCount: number): void {
        const query = resultCount > 0 && !isEmptySearch(state) ? toRecentQuery(state) : undefined;
        // The same search again (a data refresh) keeps its timer, or stays kept
        if (query === settlingQuery) { return; }
        settlingQuery = query;
        clearTimeout(settleTimer);
        if (query === undefined) { return; }
        settleTimer = setTimeout(() => {
            const settled = deps.getState();
            if (toRecentQuery(settled) === query) { recentSearchesStore.record(settled); }
        }, RECENT_SEARCHES.SETTLE_MS);
    }

    return {
        getRows,
        searched,
        record: (state) => { recentSearchesStore.record(state); },
    };
}
