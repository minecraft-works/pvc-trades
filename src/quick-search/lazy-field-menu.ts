/**
 * A field menu whose rows load on demand (ADR-021): field-menu.ts and the
 * price change submenu are not needed for the first render. Until they have
 * loaded the menu, and the list under typed text, show "Loading…"; the host
 * starts the load and redraws the open menus when it is done.
 *
 * @module quick-search/lazy-field-menu
 */

import type { SearchSide } from '../search/scope.js';
import type { FieldMenuDeps } from './field-menu-deps.js';
import type { FieldMenu, MenuEntry } from './menu-model.js';

/** What field-menu.ts provides */
export interface FieldMenuModule {
    readonly createFieldMenu: (side: SearchSide, deps: FieldMenuDeps) => FieldMenu;
}

const LOADING: readonly MenuEntry[] = [{ kind: 'heading', label: 'Loading…' }];

/**
 * Create a field's menu that builds its rows once their code has loaded
 * @param side - Buying or Paying
 * @param deps - What the menu needs from the host
 * @param getModule - field-menu.ts once loaded; the first call starts the load
 * @returns The menu
 */
export function createLazyFieldMenu(side: SearchSide, deps: FieldMenuDeps, getModule: () => FieldMenuModule | undefined): FieldMenu {
    let menu: FieldMenu | undefined;

    function getMenu(): FieldMenu | undefined {
        menu ??= getModule()?.createFieldMenu(side, deps);
        return menu;
    }

    return {
        // The loaded menu stays open while typing: so does "Loading…", for the redraw to show the rows
        getActions: query => getMenu()?.getActions(query) ?? LOADING,
        getRootMenu: () => getMenu()?.getRootMenu() ?? LOADING,
        rootLayout: 'grid',
        removeLast: () => deps.removeLast(side),
    };
}
