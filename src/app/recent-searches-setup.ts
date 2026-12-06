/**
 * Recent searches in the field menus (quick-search/recent-menu.ts, loaded on
 * demand at the first search, ADR-021): puts them on top of the field menus
 * and tells them when a search was made. A search made before the chunk has
 * loaded is kept once it has.
 *
 * @module app/recent-searches-setup
 */

import type { FieldMenu } from '../quick-search/menu-model.js';
import type { RecentMenu, RecentMenuDeps } from '../quick-search/recent-menu.js';
import { loadOnceKeeping } from './load-once.js';

/** Public API */
export interface RecentSearches {
    /** A field menu with the recent searches on top, whose picks make the search */
    readonly withRecent: (menu: FieldMenu) => FieldMenu;
    /** Enter in these fields and clicks in these results make the search */
    readonly watch: (fields: readonly HTMLInputElement[], results: HTMLElement) => void;
    /** A search ran (after each search) */
    readonly searched: (resultCount: number) => void;
}

/**
 * Create the recent searches of the field menus
 * @param deps - Search state and menus
 * @returns The recent searches handler
 */
export function createRecentSearches(deps: RecentMenuDeps): RecentSearches {
    const recentMenu = loadOnceKeeping(async () => {
        const { createRecentMenu } = await import('../quick-search/recent-menu.js');
        return createRecentMenu(deps);
    });

    function use(run: (menu: RecentMenu) => void): void {
        recentMenu.use(run, () => { /* tried again on the next use */ });
    }

    function commit(): void {
        // The search as it is now: the chunk may still be loading
        const state = deps.getState();
        use((menu) => { menu.record(state); });
    }

    function withRecent(menu: FieldMenu): FieldMenu {
        return {
            ...menu,
            getRootMenu: () => {
                const loaded = recentMenu.loaded();
                // Opened before the first search: the recent searches join once they have loaded
                if (!loaded) { use(deps.refreshMenus); }
                return [...(loaded?.getEntries() ?? []), ...menu.getRootMenu()];
            },
            onCommit: commit,
        };
    }

    function watch(fields: readonly HTMLInputElement[], results: HTMLElement): void {
        for (const field of fields) {
            field.addEventListener('keydown', (event) => {
                // After the field menu used the key: an Enter that picks a row changes the search first
                if (event.key === 'Enter' && !event.isComposing) { setTimeout(commit, 0); }
            });
        }
        // Capture: some controls in the rows (the cart button) keep their clicks to themselves.
        // Enter and + on a focused row click it; a right-click opens the row menu
        results.addEventListener('click', commit, { capture: true });
        results.addEventListener('contextmenu', commit, { capture: true });
    }

    return {
        withRecent,
        watch,
        searched: (resultCount) => {
            const state = deps.getState();
            use((menu) => { menu.searched(state, resultCount); });
        },
    };
}
