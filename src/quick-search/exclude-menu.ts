/**
 * What the Buying menu offers to leave out, under "Browse by": the
 * *Exclude categories ›* list (each category a tick box; a ticked one is a
 * "not Map Art" pill) and, once something is hidden, the *Hidden shops &
 * owners ›* list, where picking one shows it again (see ADR-042). Loaded on
 * demand (ADR-021): field-menu.ts lists these rows once it has loaded.
 *
 * @module quick-search/exclude-menu
 */

import { unhideShop } from '../app/hidden-shops.js';
import { getHiddenShops } from '../app/hidden-shops-setup.js';
import type { HiddenShop } from '../search/hidden-shops.js';
import { describeHiddenShop } from '../search/hide-shop.js';
import { LENSES } from '../search/lenses.js';
import { getExcludedLensLabels } from '../search/scope.js';
import { countPerOption, lensCheck } from './field-menu.js';
import type { FieldMenuDeps } from './field-menu-deps.js';
import type { MenuEntry, Submenu } from './menu-model.js';
import { EXCLUDE_SUBMENU_ID, HIDDEN_SUBMENU_ID } from './submenu-ids.js';

/** The rows of the Buying menu that leave things out */
interface ExcludeMenu {
    readonly getEntries: () => readonly MenuEntry[];
}

/**
 * The hidden shops and owners; none while the store has not loaded (nothing was hidden)
 * @returns Entries
 */
function getHidden(): readonly HiddenShop[] {
    return getHiddenShops()?.getAll() ?? [];
}

/** Categories by name, like the category tiles */
const MENU_LENSES = LENSES.toSorted((a, b) => a.label.localeCompare(b.label));

/**
 * The Hidden shops & owners list: picking one shows it again (with Undo)
 * @param query - Text typed in the list
 * @returns Menu rows
 */
function getHiddenEntries(query: string): readonly MenuEntry[] {
    const typed = query.trim().toLowerCase();
    return getHidden()
        .filter(entry => describeHiddenShop(entry).toLowerCase().includes(typed))
        .map((entry): MenuEntry => ({
            kind: 'action',
            action: {
                label: describeHiddenShop(entry),
                detail: 'Show again',
                actionLabel: 'Show again in the results',
                tone: 'who',
                accept: () => { unhideShop(entry); },
            },
        }));
}

const hiddenSubmenu: Submenu = { id: HIDDEN_SUBMENU_ID, title: 'Hidden shops & owners', layout: 'list', getEntries: getHiddenEntries };

/**
 * Create the rows of the Buying menu that leave things out
 * @param deps - The Buying menu's dependencies
 * @returns The rows to list under "Browse by"
 */
export function createExcludeMenu(deps: FieldMenuDeps): ExcludeMenu {
    /**
     * Results each category holds with the current search, exclusions left out
     * @returns Count per category
     */
    const countLenses = (): ReadonlyMap<string, number> => countPerOption({
        trades: deps.getTrades(), match: deps.createSearchMatcher('excludedLenses'), perItem: deps.getScope().filters.bestPerItem,
        ids: LENSES.map(lens => lens.id), isIn: lensCheck('buy'),
    });

    const excludeSubmenu: Submenu = {
        id: EXCLUDE_SUBMENU_ID,
        title: 'Exclude categories',
        layout: 'grid',
        getEntries: (query) => {
            const typed = query.trim().toLowerCase();
            const counts = countLenses();
            const { excludedLenses } = deps.getScope();
            // The same tile grid as the Paying categories; the back row names the list
            return [
                { kind: 'heading', label: '', section: 'categories' },
                ...MENU_LENSES.filter(lens => lens.label.toLowerCase().includes(typed)).map((lens): MenuEntry => ({
                    kind: 'toggle',
                    label: lens.label,
                    detail: (counts.get(lens.id) ?? 0).toLocaleString(),
                    title: `Leave out trades that sell ${lens.label}`,
                    checked: excludedLenses.includes(lens.id),
                    toggle: () => { deps.toggleExcludedLens(lens.id); },
                })),
            ];
        },
    };

    return {
        getEntries: () => {
            const excluded = getExcludedLensLabels(deps.getScope()).join(', ');
            const hidden = getHidden().length;
            const hiddenRow: MenuEntry = { kind: 'submenu', label: 'Hidden shops & owners', detail: String(hidden), tone: 'who', submenu: hiddenSubmenu };
            return [
                { kind: 'submenu', label: 'Exclude categories', detail: excluded, tone: 'what', submenu: excludeSubmenu },
                ...(hidden > 0 ? [hiddenRow] : []),
            ];
        },
    };
}
