/**
 * The quick search's lazy chunks (ADR-021): the menus themselves, their
 * rows, the Exclude rows and the pill row. None is needed for the first
 * render; they start loading as the search fields are set up, and a failed
 * load the user waits for is told in a toast and tried again at the next use.
 *
 * @module app/quick-search-chunks
 */

import type { Autocomplete } from '../quick-search/autocomplete.js';
import type * as ExcludeMenu from '../quick-search/exclude-menu.js';
import { createLazyAutocomplete } from '../quick-search/lazy-autocomplete.js';
import type { FieldMenuModule } from '../quick-search/lazy-field-menu.js';
import type { FieldMenu } from '../quick-search/menu-model.js';
import type * as ScopePillsModule from '../quick-search/scope-pills.js';
import { createReportingUse } from './lazy-feature.js';
import { type LoadedOnce, loadOnceKeeping } from './load-once.js';

/** Run work with a lazy module once it is in (see createReportingUse) */
type Use<T> = (work: (module: T) => void) => void;

/** The quick search's lazy chunks and how to wait for them */
export interface QuickSearchChunks {
    /** The field menus' rows (field-menu.ts) */
    readonly fieldMenus: LoadedOnce<FieldMenuModule>;
    readonly excludeMenu: LoadedOnce<typeof ExcludeMenu>;
    readonly useFieldMenus: Use<FieldMenuModule>;
    readonly useExcludeMenu: Use<typeof ExcludeMenu>;
    readonly useScopePills: Use<typeof ScopePillsModule>;
    /**
     * Attach a field's menu, which works once its code is in
     * @param input - Search field
     * @param getNames - Unique item names to suggest from
     * @param menu - Lenses, shops and filters of this field
     */
    readonly attachMenu: (input: HTMLInputElement, getNames: () => readonly string[], menu: FieldMenu) => Autocomplete;
    /**
     * Start loading the menus, their rows and the pills, before anyone waits for them
     * @param refreshMenus - Redraws the open menus once their code is in
     */
    readonly prefetch: (refreshMenus: () => void) => void;
}

/**
 * Create the loaders of the quick search's chunks
 * @param onMenuVisibilityChange - Told when a field menu opens (true) or closes (false), once the menus are in
 * @returns The chunks
 */
export function createQuickSearchChunks(onMenuVisibilityChange: (open: boolean) => void): QuickSearchChunks {
    const fieldMenus = loadOnceKeeping((): Promise<FieldMenuModule> => import('../quick-search/field-menu.js'));
    // The menus themselves; once in, they tell when one opens or closes
    const searchMenus = loadOnceKeeping(async () => {
        const module = await import('./search-menu-lazy.js');
        module.onMenuVisibilityChange(onMenuVisibilityChange);
        return module;
    });
    const excludeMenu = loadOnceKeeping(() => import('../quick-search/exclude-menu.js'));
    const scopePills = loadOnceKeeping(() => import('../quick-search/scope-pills.js'));
    const useSearchMenus = createReportingUse(searchMenus, 'the search menu');

    return {
        fieldMenus,
        excludeMenu,
        useFieldMenus: createReportingUse(fieldMenus, 'the search menu'),
        useExcludeMenu: createReportingUse(excludeMenu, 'the search menu'),
        useScopePills: createReportingUse(scopePills, 'the search filters'),
        attachMenu: (input, getNames, menu) => createLazyAutocomplete({ input, getNames, menu, loaded: searchMenus.loaded, use: useSearchMenus }),
        prefetch: (refreshMenus) => {
            searchMenus.load().then(refreshMenus).catch(() => { /* tried again when a menu opens */ });
            fieldMenus.load().then(refreshMenus).catch(() => { /* tried again when a menu opens */ });
            scopePills.load().catch(() => { /* tried again at the next change of the scope */ });
        },
    };
}
