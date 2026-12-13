import { describe, expect, test, vi } from 'vitest';

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { EMPTY_SCOPE, type SearchScope } from '../search/scope.js';
import { collectPills, type ScopePillActions } from './scope-pill-specs.js';
import { BIOME_SUBMENU_ID, NEARBY_SUBMENU_ID, SHOP_SUBMENU_ID } from './submenu-ids.js';

/**
 * Actions on a scope that changes as the pills set it
 * @param initial - The scope before any pill changes it
 * @returns The actions, and the scope they made
 */
function actionsFor(initial: SearchScope): ScopePillActions & { scope: () => SearchScope } {
    let scope = initial;
    return {
        scope: () => scope,
        getScope: () => scope,
        describeNearby: ({ radius }) => ({ label: `${String(radius)} of spawn`, title: 'Distances from spawn' }),
        setScope: (next) => { scope = next; },
        openMenu: vi.fn<ScopePillActions['openMenu']>(),
    };
}

const FULL_SCOPE: SearchScope = {
    ...EMPTY_SCOPE,
    payLens: 'currency',
    buyLens: 'food',
    payBiome: 'forest',
    excludedLenses: ['mapart'],
    shop: { owner: 'Ann', shop: 'Farm' },
    nearby: { radius: 500, origin: 'spawn' },
    filters: { ...EMPTY_SCOPE.filters, bestPerItem: true },
    priceChange: { direction: 'down', window: '24h' },
};

describe('collectPills', () => {
    test('a scope that narrows nothing has no pills', () => {
        expect(collectPills(EMPTY_SCOPE, actionsFor(EMPTY_SCOPE))).toEqual([]);
    });

    test('lists what, then who, then how: Buying before Paying', () => {
        const pills = collectPills(FULL_SCOPE, actionsFor(FULL_SCOPE));
        expect(pills.map(pill => pill.id)).toEqual([
            'lens-buy', 'not-mapart', 'lens-pay', 'biome-pay', 'shop', 'nearby', 'filter-best', 'price-change',
        ]);
        expect(pills.map(pill => [pill.prefix, pill.label])).toEqual([
            ['buying', 'Food'], ['not', 'Map Art'], ['paying with', 'Admin Currency'], ['paying from', 'Forest'],
            ['at', 'Farm'], ['within', '500 of spawn'], [undefined, 'Best per item'], [undefined, expect.stringMatching(/^Cheapest /)],
        ]);
    });

    test('removing a pill drops only its part of the current scope', () => {
        const actions = actionsFor(FULL_SCOPE);
        const pills = collectPills(FULL_SCOPE, actions);
        for (const pill of pills) { pill.remove(); }
        expect(actions.scope()).toEqual(EMPTY_SCOPE);
    });

    test('changing a pill opens its field\'s menu where it is picked', () => {
        const actions = actionsFor(FULL_SCOPE);
        const pills = new Map(collectPills(FULL_SCOPE, actions).map(pill => [pill.id, pill]));
        pills.get('biome-pay')?.edit();
        pills.get('shop')?.edit();
        pills.get('nearby')?.edit();
        pills.get('lens-pay')?.edit();
        expect(vi.mocked(actions.openMenu).mock.calls).toEqual([
            ['pay', BIOME_SUBMENU_ID], ['buy', SHOP_SUBMENU_ID], ['buy', NEARBY_SUBMENU_ID], ['pay'],
        ]);
    });

    test('an owner\'s shops read "by", and all admin shops are one group', () => {
        const byOwner = { ...EMPTY_SCOPE, shop: { owner: 'Ann' } };
        expect(collectPills(byOwner, actionsFor(byOwner)).map(pill => [pill.prefix, pill.label])).toEqual([['by', 'Ann']]);
        const admin = { ...EMPTY_SCOPE, shop: { owner: ADMIN_SHOP_OWNER } };
        const [pill] = collectPills(admin, actionsFor(admin));
        expect(pill?.prefix).toBeUndefined();
        expect(pill?.description).toMatch(/^Shop filter /);
    });
});
