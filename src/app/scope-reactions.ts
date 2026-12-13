/**
 * What the quick search does when the search scope or the player's position
 * changes: redraw the pills and the open menus, load the biome item rules
 * when a biome is in the scope, and run the search again.
 *
 * @module app/scope-reactions
 */

import { loadBiomeRules } from '../search/biomes.js';
import type { SearchScope } from '../search/scope.js';
import { searchScopeStore } from '../stores/index.js';
import type { App } from './app.js';
import { getDistanceOrigin } from './nearby-setup.js';
import type { SearchFieldMenus } from './search-field-menus.js';

/** What the reactions redraw */
export interface ScopeReactionsDeps {
    readonly app: App;
    /** Draw the pill row */
    readonly renderPills: () => void;
    readonly menus: Pick<SearchFieldMenus, 'get' | 'refresh'>;
}

/** The quick search's reactions to the scope and the position */
export interface ScopeReactions {
    /** Redraw the pills and open menus, and re-run the search, after the scope changed */
    readonly onScopeChanged: () => void;
    /**
     * The player's position or name changed, or Nearby's runtime loaded:
     * while Nearby is on, redraw its pill and the open menus, and re-run the
     * search when the origin moved (the tracker already throttles live positions)
     */
    readonly onPositionChanged: () => void;
    /**
     * Load the biome item rules (once, ADR-021), then redo the open menus, which
     * counted every biome as empty until now, and the search if a biome is in it.
     */
    readonly loadBiomes: () => void;
    /** Set the scope without the search its change runs: the caller runs its own (or none before data loads) */
    readonly setWithoutSearch: (scope: SearchScope) => void;
}

/**
 * The distance origin as a string, to tell when it moved
 * @returns Key of the current origin
 */
function getOriginKey(): string {
    return JSON.stringify(getDistanceOrigin());
}

/**
 * Create the reactions to the scope and the position
 * @param deps - The app, the pill row and the menus
 * @returns The reactions
 */
export function createScopeReactions(deps: ScopeReactionsDeps): ScopeReactions {
    const { app, renderPills, menus } = deps;
    // True while a scope is set that runs its own search
    let applying = false;
    let biomesRequested = false;
    /** The distance origin the last position change saw, see onPositionChanged */
    let lastOriginKey = '';

    function loadBiomes(): void {
        if (biomesRequested) { return; }
        biomesRequested = true;
        void loadBiomeRules().then(() => {
            menus.refresh();
            const { buyBiome, payBiome } = searchScopeStore.get();
            // Re-rendering the rows would drop the keyboard focus, so only when the results change
            if (buyBiome !== undefined || payBiome !== undefined) { app.search.search(); }
        });
    }

    return {
        loadBiomes,
        onScopeChanged: () => {
            const scope = searchScopeStore.get();
            lastOriginKey = getOriginKey();
            if (scope.buyBiome !== undefined || scope.payBiome !== undefined) { loadBiomes(); }
            renderPills();
            menus.refresh();
            if (!applying) { app.search.search(); }
        },
        onPositionChanged: () => {
            const key = getOriginKey();
            const moved = key !== lastOriginKey;
            lastOriginKey = key;
            // Also when the runtime loaded: an open Nearby submenu gets its rows
            menus.get('buy').refresh();
            if (!searchScopeStore.get().nearby) { return; }
            renderPills();
            // Before the first data load there is nothing to measure (and the loading message stays)
            if (moved && app.dataLoader.getAllTrades().length > 0) { app.search.search(); }
        },
        setWithoutSearch: (scope) => {
            applying = true;
            searchScopeStore.set(scope);
            applying = false;
        },
    };
}
