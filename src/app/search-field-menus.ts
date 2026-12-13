/**
 * The Buying and Paying fields' menus (quick-search/autocomplete.ts, its own
 * chunk, ADR-021): attaching them to the fields, redrawing and closing them,
 * and opening one on a submenu once the lazy rows it is in have loaded.
 *
 * @module app/search-field-menus
 */

import type { Autocomplete } from '../quick-search/autocomplete.js';
import type { ExcludeMenuModule } from '../quick-search/field-menu-deps.js';
import type { FieldMenuModule } from '../quick-search/lazy-field-menu.js';
import type { FieldMenu } from '../quick-search/menu-model.js';
import { EXCLUDE_SUBMENU_ID, HIDDEN_SUBMENU_ID } from '../quick-search/submenu-ids.js';
import type { SearchSide } from '../search/scope.js';
import type { QuickSearchChunks } from './quick-search-chunks.js';

/** A search field and what its menu lists */
export interface SearchField {
    readonly input: HTMLInputElement;
    /** Unique item names to suggest from */
    readonly getNames: () => readonly string[];
    /** Lenses, shops and filters of this field */
    readonly menu: FieldMenu;
}

/** The menus of both search fields */
export interface SearchFieldMenus {
    /** Attach the fields' menus (once, as the fields are set up) */
    readonly attach: (fields: Readonly<Record<SearchSide, SearchField>>) => void;
    /** A field's menu; only once attached */
    readonly get: (side: SearchSide) => Autocomplete;
    /** Redraw both open menus, e.g. once rows they wait for have loaded */
    readonly refresh: () => void;
    readonly close: () => void;
    /** Open a field's menu, or one of its submenus; a submenu waits for the lazy rows it is in to load */
    readonly open: (side: SearchSide, submenuId?: string) => void;
    /** The field menus' rows (field-menu.ts), once loaded; the first call loads them and redraws the menus when they arrive */
    readonly getFieldMenus: () => FieldMenuModule | undefined;
    /** Buying's rows that leave things out (ADR-042), once loaded; the first call loads them and redraws the menu when they arrive */
    readonly getExcludeMenu: () => ExcludeMenuModule | undefined;
}

/**
 * Create the menus of the search fields
 * @param chunks - The quick search's lazy chunks
 * @returns The menus; attach them as the fields are set up
 */
export function createSearchFieldMenus(chunks: QuickSearchChunks): SearchFieldMenus {
    const { fieldMenus, excludeMenu, useFieldMenus, useExcludeMenu, attachMenu } = chunks;
    let attached: Readonly<Record<SearchSide, Autocomplete>> | undefined;

    function get(side: SearchSide): Autocomplete {
        if (!attached) { throw new Error('Search fields not set up'); }
        return attached[side];
    }

    function refresh(): void {
        attached?.buy.refresh();
        attached?.pay.refresh();
    }

    function open(side: SearchSide, submenuId?: string): void {
        const autocomplete = get(side);
        if (submenuId === undefined) {
            autocomplete.openMenu();
            return;
        }
        useFieldMenus(() => {
            if (submenuId !== EXCLUDE_SUBMENU_ID && submenuId !== HIDDEN_SUBMENU_ID) {
                autocomplete.openMenu(submenuId);
                return;
            }
            useExcludeMenu(() => { autocomplete.openMenu(submenuId); });
        });
    }

    return {
        get,
        refresh,
        open,
        attach: ({ buy, pay }) => {
            attached = {
                buy: attachMenu(buy.input, buy.getNames, buy.menu),
                pay: attachMenu(pay.input, pay.getNames, pay.menu),
            };
        },
        close: () => {
            attached?.buy.close();
            attached?.pay.close();
        },
        getFieldMenus: () => {
            const module = fieldMenus.loaded();
            if (!module) { useFieldMenus(refresh); }
            return module;
        },
        getExcludeMenu: () => {
            const module = excludeMenu.loaded();
            if (!module) { useExcludeMenu(() => { attached?.buy.refresh(); }); }
            return module;
        },
    };
}
