/**
 * Pill row under the search fields: one pill per active lens, biome,
 * excluded lens ("not Map Art"), shop filter, Nearby filter and trade filter, in WHAT → WHO → HOW order. Clicking a pill opens the menu to
 * change it; its ✕ removes it. The row is hidden while nothing narrows the
 * results. Alt+1…4 toggle the trade filters from anywhere.
 *
 * @module quick-search/scope-pills
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import { findBiome } from '../search/biomes.js';
import { findLens } from '../search/lenses.js';
import type { NearbyDescription, NearbyFilter } from '../search/nearby.js';
import { describePriceChange, priceChangePillLabel } from '../search/price-change.js';
import { getScopeBiome, isScopeActive, type SearchScope, type SearchSide, toggleExcludedLens, TRADE_FILTERS } from '../search/scope.js';
import { ADMIN_SHOPS_LABEL, formatShopFilter, isAdminFilter } from '../search/shop-filter.js';
import type { QuickFilters, ShopFilter } from '../types.js';
import { BIOME_SUBMENU_ID, EXCLUDE_SUBMENU_ID, NEARBY_SUBMENU_ID, SHOP_SUBMENU_ID } from './field-menu.js';
import type { ScopeTone } from './menu-model.js';
import { PRICE_CHANGE_SUBMENU_ID } from './price-change-menu.js';

/** Dependencies from the host module */
export interface ScopePillsDeps {
    getScope: () => SearchScope;
    /** Pill text and tooltip of the Nearby filter, which follow the player's position */
    describeNearby: (nearby: NearbyFilter) => NearbyDescription;
    /** Replace the scope, e.g. without one pill */
    setScope: (scope: SearchScope) => void;
    /** Open a field's menu, or one of its submenus, to change a pill */
    openMenu: (side: SearchSide, submenuId?: string) => void;
    /** Focus a search field, e.g. after its last pill was removed */
    focusField: (side: SearchSide) => void;
}

/** Public API */
export interface ScopePills {
    /** Redraw the row from the current scope */
    render: () => void;
}

interface PillSpec {
    readonly id: string;
    readonly tone: ScopeTone;
    /** Field the pill belongs to */
    readonly side: SearchSide;
    readonly prefix: string | undefined;
    readonly label: string;
    /** Accessible name of the pill */
    readonly description: string;
    /** Tooltip of the pill; "Change" by default */
    readonly title?: string;
    readonly edit: () => void;
    readonly remove: () => void;
}

const LENS_PREFIX: Readonly<Record<SearchSide, string>> = { buy: 'buying', pay: 'paying with' };
const BIOME_PREFIX: Readonly<Record<SearchSide, string>> = { buy: 'buying from', pay: 'paying from' };

function pillTemplate(pill: PillSpec, onRemove: () => void): TemplateResult {
    return html`<span class="scope-pill scope-pill--${pill.tone}" data-pill=${pill.id} role="listitem">
        <button type="button" class="scope-pill-body" title=${pill.title ?? 'Change'} aria-label=${`${pill.description}. Change`} @click=${pill.edit}>
            ${pill.prefix ? html`<span class="scope-pill-prefix">${pill.prefix}</span> ` : nothing}<span class="scope-pill-label">${pill.label}</span>
        </button>
        <button type="button" class="scope-pill-clear" title="Remove" aria-label=${`Remove ${pill.description}`} @click=${onRemove}>✕</button>
    </span>`;
}

/**
 * Render the pill row into its container and keep it in sync on {@link ScopePills.render}.
 * @param container - Element that receives the pills
 * @param deps - Host callbacks
 * @returns Pill row handler
 */
export function createScopePills(container: HTMLElement, deps: ScopePillsDeps): ScopePills {
    function lensPill(scope: SearchScope, side: SearchSide): PillSpec | undefined {
        const lens = findLens(side === 'buy' ? scope.buyLens : scope.payLens);
        if (!lens) { return undefined; }
        return {
            side,
            id: `lens-${side}`,
            tone: 'what',
            prefix: LENS_PREFIX[side],
            label: lens.label,
            description: `Category ${LENS_PREFIX[side]} ${lens.label}`,
            // The field's menu opens on its categories
            edit: () => { deps.openMenu(side); },
            remove: () => { deps.setScope(side === 'buy' ? { ...deps.getScope(), buyLens: undefined } : { ...deps.getScope(), payLens: undefined }); },
        };
    }

    function biomePill(scope: SearchScope, side: SearchSide): PillSpec | undefined {
        const biome = findBiome(getScopeBiome(scope, side));
        if (!biome) { return undefined; }
        return {
            side,
            id: `biome-${side}`,
            tone: 'what',
            prefix: BIOME_PREFIX[side],
            label: biome.label,
            description: `Biome ${BIOME_PREFIX[side]} ${biome.label}`,
            // The field's menu opens on the biomes
            edit: () => { deps.openMenu(side, BIOME_SUBMENU_ID); },
            remove: () => { deps.setScope(side === 'buy' ? { ...deps.getScope(), buyBiome: undefined } : { ...deps.getScope(), payBiome: undefined }); },
        };
    }

    function excludedLensPills(scope: SearchScope): readonly PillSpec[] {
        return scope.excludedLenses.map(id => findLens(id)).filter(lens => lens !== undefined).map((lens): PillSpec => ({
            side: 'buy',
            id: `not-${lens.id}`,
            tone: 'what',
            prefix: 'not',
            label: lens.label,
            description: `Excluded category ${lens.label}`,
            edit: () => { deps.openMenu('buy', EXCLUDE_SUBMENU_ID); },
            remove: () => { deps.setScope(toggleExcludedLens(deps.getScope(), lens.id)); },
        }));
    }

    function shopPill(shop: ShopFilter): PillSpec {
        const remove = (): void => { deps.setScope({ ...deps.getScope(), shop: undefined }); };
        // All admin shops as one group, named like their row in the menu (where it is picked)
        if (isAdminFilter(shop) && shop.shop === undefined) {
            return {
                id: 'shop', tone: 'who', side: 'buy', prefix: undefined, label: ADMIN_SHOPS_LABEL,
                description: `Shop filter ${ADMIN_SHOPS_LABEL}`, edit: () => { deps.openMenu('buy'); }, remove,
            };
        }
        return {
            id: 'shop', tone: 'who', side: 'buy', prefix: shop.shop ? 'at' : 'by', label: shop.shop ?? shop.owner,
            description: `Shop filter ${formatShopFilter(shop)}`, edit: () => { deps.openMenu('buy', SHOP_SUBMENU_ID); }, remove,
        };
    }

    function collectPills(scope: SearchScope): readonly PillSpec[] {
        const pills: PillSpec[] = [];
        for (const side of ['buy', 'pay'] as const) {
            for (const pill of [lensPill(scope, side), biomePill(scope, side)]) {
                if (pill) { pills.push(pill); }
            }
            if (side === 'buy') { pills.push(...excludedLensPills(scope)); }
        }
        if (scope.shop) { pills.push(shopPill(scope.shop)); }
        if (scope.nearby) {
            const { label, title } = deps.describeNearby(scope.nearby);
            pills.push({
                label, side: 'buy', id: 'nearby', tone: 'who', prefix: 'within', title: `${title}. Click to change`,
                description: `Nearby: within ${label}`,
                edit: () => { deps.openMenu('buy', NEARBY_SUBMENU_ID); },
                remove: () => { deps.setScope({ ...deps.getScope(), nearby: undefined }); },
            });
        }
        for (const spec of TRADE_FILTERS) {
            if (!scope.filters[spec.key]) { continue; }
            pills.push({
                side: 'buy',
                id: `filter-${spec.param}`,
                tone: 'how',
                prefix: undefined,
                label: spec.label,
                description: `Filter ${spec.menuLabel}`,
                edit: () => { deps.openMenu('buy'); },
                remove: () => { deps.setScope({ ...deps.getScope(), filters: { ...deps.getScope().filters, [spec.key]: false } }); },
            });
        }
        if (scope.priceChange) {
            pills.push({
                side: 'buy',
                id: 'price-change',
                tone: 'how',
                prefix: undefined,
                label: priceChangePillLabel(scope.priceChange),
                description: `Filter ${describePriceChange(scope.priceChange)}`,
                edit: () => { deps.openMenu('buy', PRICE_CHANGE_SUBMENU_ID); },
                remove: () => { deps.setScope({ ...deps.getScope(), priceChange: undefined }); },
            });
        }
        return pills;
    }

    /**
     * Remove a pill and keep keyboard focus in the row: on the next pill's ✕,
     * or on the pill's search field when none are left
     * @param pill - Pill to remove
     */
    function removePill(pill: PillSpec): void {
        const ids = [...container.querySelectorAll<HTMLElement>('[data-pill]')].map(element => element.dataset['pill']);
        const index = ids.indexOf(pill.id);
        pill.remove();
        const clears = [...container.querySelectorAll<HTMLElement>('.scope-pill-clear')];
        const next = clears[Math.min(index, clears.length - 1)];
        if (next) {
            next.focus();
        } else {
            deps.focusField(pill.side);
        }
    }

    function renderPills(): void {
        const scope = deps.getScope();
        container.classList.toggle('hidden', !isScopeActive(scope));
        render(html`${collectPills(scope).map(pill => pillTemplate(pill, () => { removePill(pill); }))}`, container);
    }

    renderPills();
    return { render: renderPills };
}

/**
 * Alt+1…4 toggle the trade filters, in menu order.
 * @param event - Keydown event
 * @param toggle - Flip a filter
 * @returns True if the event was a filter shortcut
 */
export function handleFilterShortcut(event: KeyboardEvent, toggle: (key: keyof QuickFilters) => void): boolean {
    if (!event.altKey || event.ctrlKey || event.metaKey) { return false; }
    const digit = /^Digit(?<n>\d)$/.exec(event.code)?.groups?.['n'];
    const spec = digit ? TRADE_FILTERS[Number(digit) - 1] : undefined;
    if (!spec) { return false; }
    toggle(spec.key);
    return true;
}
