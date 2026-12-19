/**
 * The pills of the pill row (scope-pills.ts) for a search scope: one per
 * active lens, biome, excluded lens ("not Map Art"), shop filter, map art\n * picture, Nearby
 * filter and trade filter, in WHAT → WHO → HOW order, each with what
 * changing and removing it does. Pure: the row draws them.
 *
 * @module quick-search/scope-pill-specs
 */

import { findBiome } from '../search/biomes.js';
import { findLens } from '../search/lenses.js';
import type { NearbyDescription, NearbyFilter } from '../search/nearby.js';
import { describePriceChange, priceChangePillLabel } from '../search/price-change.js';
import { getScopeBiome, type PictureFilter, type SearchScope, type SearchSide, toggleExcludedLens, TRADE_FILTERS } from '../search/scope.js';
import { ADMIN_SHOPS_LABEL, formatShopFilter, isAdminFilter, type ShopFilter } from '../search/shop-filter.js';
import type { ScopeTone } from './menu-model.js';
import { BIOME_SUBMENU_ID, EXCLUDE_SUBMENU_ID, NEARBY_SUBMENU_ID, PRICE_CHANGE_SUBMENU_ID, SHOP_SUBMENU_ID } from './submenu-ids.js';

/** What the pills change */
export interface ScopePillActions {
    getScope: () => SearchScope;
    /** Pill text and tooltip of the Nearby filter, which follow the player's position */
    describeNearby: (nearby: NearbyFilter) => NearbyDescription;
    /** Replace the scope, e.g. without one pill */
    setScope: (scope: SearchScope) => void;
    /** Open a field's menu, or one of its submenus, to change a pill */
    openMenu: (side: SearchSide, submenuId?: string) => void;
}

/** One pill */
export interface PillSpec {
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

function lensPill(scope: SearchScope, side: SearchSide, deps: ScopePillActions): PillSpec | undefined {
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

function biomePill(scope: SearchScope, side: SearchSide, deps: ScopePillActions): PillSpec | undefined {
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

function excludedLensPills(scope: SearchScope, deps: ScopePillActions): readonly PillSpec[] {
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

function shopPill(shop: ShopFilter, deps: ScopePillActions): PillSpec {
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

/**
 * The picture filter's pill: the trades that sell one map art picture
 * @param picture - The picture
 * @param deps - What the pills change
 * @returns The pill
 */
function picturePill(picture: PictureFilter, deps: ScopePillActions): PillSpec {
    return {
        id: 'picture', tone: 'what', side: 'buy', prefix: 'picture', label: picture.name,
        description: `Map art picture ${picture.name}`, title: 'The trades that sell this picture, whatever their item is called',
        edit: () => { deps.openMenu('buy'); },
        remove: () => { deps.setScope({ ...deps.getScope(), picture: undefined }); },
    };
}

function nearbyPill(nearby: NearbyFilter, deps: ScopePillActions): PillSpec {
    const { label, title } = deps.describeNearby(nearby);
    return {
        label, side: 'buy', id: 'nearby', tone: 'who', prefix: 'within', title: `${title}. Click to change`,
        description: `Nearby: within ${label}`,
        edit: () => { deps.openMenu('buy', NEARBY_SUBMENU_ID); },
        remove: () => { deps.setScope({ ...deps.getScope(), nearby: undefined }); },
    };
}

/**
 * The pills of the trade filters and the price change, all on Buying
 * @param scope - The search scope
 * @param deps - What the pills change
 * @returns One pill per filter that is on
 */
function filterPills(scope: SearchScope, deps: ScopePillActions): readonly PillSpec[] {
    const pills = TRADE_FILTERS.filter(spec => scope.filters[spec.key]).map((spec): PillSpec => ({
        side: 'buy',
        id: `filter-${spec.param}`,
        tone: 'how',
        prefix: undefined,
        label: spec.label,
        description: `Filter ${spec.menuLabel}`,
        edit: () => { deps.openMenu('buy'); },
        remove: () => { deps.setScope({ ...deps.getScope(), filters: { ...deps.getScope().filters, [spec.key]: false } }); },
    }));
    if (!scope.priceChange) { return pills; }
    return [...pills, {
        side: 'buy',
        id: 'price-change',
        tone: 'how',
        prefix: undefined,
        label: priceChangePillLabel(scope.priceChange),
        description: `Filter ${describePriceChange(scope.priceChange)}`,
        edit: () => { deps.openMenu('buy', PRICE_CHANGE_SUBMENU_ID); },
        remove: () => { deps.setScope({ ...deps.getScope(), priceChange: undefined }); },
    }];
}

/**
 * The pills of a scope, in WHAT → WHO → HOW order: per field its category
 * and biome (and Buying's excluded categories), then the shop and Nearby,
 * then the filters
 * @param scope - The search scope
 * @param deps - What the pills change
 * @returns One pill per part of the scope that narrows the results
 */
export function collectPills(scope: SearchScope, deps: ScopePillActions): readonly PillSpec[] {
    const pills: PillSpec[] = [];
    for (const side of ['buy', 'pay'] as const) {
        for (const pill of [lensPill(scope, side, deps), biomePill(scope, side, deps)]) {
            if (pill) { pills.push(pill); }
        }
        if (side === 'buy') { pills.push(...excludedLensPills(scope, deps)); }
    }
    if (scope.picture) { pills.push(picturePill(scope.picture, deps)); }
    if (scope.shop) { pills.push(shopPill(scope.shop, deps)); }
    if (scope.nearby) { pills.push(nearbyPill(scope.nearby, deps)); }
    pills.push(...filterPills(scope, deps));
    return pills;
}
