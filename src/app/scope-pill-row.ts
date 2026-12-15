/**
 * The pill row under the search fields (quick-search/scope-pills.ts). Its
 * code loads on demand (ADR-021): the row stays hidden until a scope narrows
 * the results. A failed load is told and tried again at the next change of
 * the scope or the next menu opening.
 *
 * @module app/scope-pill-row
 */

import type * as ScopePillsModule from '../quick-search/scope-pills.js';
import { isScopeActive, type SearchSide } from '../search/scope.js';
import { searchScopeStore } from '../stores/index.js';
import { getElement, SEARCH_GIVE_ID, SEARCH_WANT_ID } from './dom.js';
import { describeNearbyFilter } from './nearby-setup.js';

/** The pill row */
export interface PillRow {
    /** Draw the row, loading its code when a scope first narrows the results */
    readonly render: () => void;
    /** Whether the row is drawn: its code is in */
    readonly isDrawn: () => boolean;
}

/**
 * Create the pill row
 * @param useScopePills - Run work with the row's code once it is in
 * @param openMenu - Open a field's menu, or one of its submenus, to change a pill
 * @returns The row
 */
export function createPillRow(
    useScopePills: (work: (module: typeof ScopePillsModule) => void) => void,
    openMenu: (side: SearchSide, submenuId?: string) => void,
): PillRow {
    let scopePills: ScopePillsModule.ScopePills | undefined;
    return {
        isDrawn: () => scopePills !== undefined,
        render: () => {
            if (!scopePills && !isScopeActive(searchScopeStore.get())) { return; }
            useScopePills(({ createScopePills }) => {
                if (scopePills) {
                    scopePills.render();
                    return;
                }
                // Drawn on creation
                scopePills = createScopePills(getElement('scope-pills'), {
                    openMenu,
                    getScope: () => searchScopeStore.get(),
                    describeNearby: describeNearbyFilter,
                    setScope: (scope) => { searchScopeStore.set(scope); },
                    focusField: (side) => { getElement(side === 'buy' ? SEARCH_WANT_ID : SEARCH_GIVE_ID).focus(); },
                });
            });
        },
    };
}
