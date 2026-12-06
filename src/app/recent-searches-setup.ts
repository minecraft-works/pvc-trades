/**
 * Recent searches in the field menus (quick-search/recent-menu.ts, loaded on
 * demand at the first search, ADR-021): puts them on top of the field menus
 * and tells them when a search was made. A search made before the chunk has
 * loaded is kept once it has.
 *
 * An open menu keeps the recent searches it opened with: one made while it
 * is open (the settle timer, a click in the results) shows the next time it
 * opens, so no row moves under the keyboard highlight or the pointer. Only
 * forgetting one redraws the menu, without it.
 *
 * @module app/recent-searches-setup
 */

import type { FieldMenu, RecentRow } from '../quick-search/menu-model.js';
import type { RecentMenu, RecentMenuDeps } from '../quick-search/recent-menu.js';
import { loadOnceKeeping } from './load-once.js';

/** Dependencies from the host module */
export interface RecentSearchesDeps extends RecentMenuDeps {
    /** Redraw the open field menus, after a recent search was forgotten */
    readonly refreshMenus: () => void;
}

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
export function createRecentSearches(deps: RecentSearchesDeps): RecentSearches {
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
        // The rows as the menu last opened
        let shown: readonly RecentRow[] = [];

        function forget(id: string): void {
            shown = shown.filter(row => row.id !== id);
            deps.refreshMenus();
        }

        function onOpen(): void {
            menu.onOpen?.();
            const loaded = recentMenu.loaded();
            // Opened before the first search: they show from the next opening
            if (!loaded) { recentMenu.load().catch(() => { /* tried again on the next opening */ }); }
            shown = (loaded?.getRows() ?? []).map(row => ({
                ...row,
                forget: () => {
                    row.forget();
                    forget(row.id);
                },
            }));
        }

        return {
            ...menu,
            getRootMenu: () => (shown.length === 0
                ? menu.getRootMenu()
                : [{ kind: 'heading', label: 'Recent', section: 'recent' }, ...shown, ...menu.getRootMenu()]),
            onOpen,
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
