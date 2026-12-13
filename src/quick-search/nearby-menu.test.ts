import { describe, expect, test, vi } from 'vitest';

import type { MyPosition, NearbyFilter } from '../search/nearby.js';
import { EMPTY_SCOPE } from '../search/scope.js';
import type { FilterResult } from '../search/trade-filter.js';
import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import type { ActionSuggestion } from './menu-model.js';
import { createNearbySubmenu, type NearbyMenuDeps } from './nearby-menu.js';

const at = (x: number, z: number): Trade => ({ ...createTrade(1, 1, `Shop ${String(x)}`, 1), x, z, world: 'overworld' });
const TRADES = [at(100, 0), at(400, 0), at(900, 0), at(3000, 0)];

function matchAll(trade: Trade): FilterResult {
    return { trade, matchResult: true, matchCost: false, displayName: trade.resultName, displayAmount: 1 };
}

function menuDeps(me: MyPosition, nearby?: NearbyFilter) {
    return {
        getTrades: () => TRADES,
        getScope: () => ({ ...EMPTY_SCOPE, nearby }),
        createSearchMatcher: () => matchAll,
        getMyPosition: () => me,
        setNearby: vi.fn<(filter: NearbyFilter | undefined) => void>(),
        setPlayerName: vi.fn<(name: string) => void>(),
    } satisfies NearbyMenuDeps;
}

function actions(deps: NearbyMenuDeps, query = ''): ActionSuggestion[] {
    return createNearbySubmenu(deps).getEntries(query).flatMap(entry => entry.kind === 'action' ? [entry.action] : []);
}

const blocks = (radius: number): string => `${radius.toLocaleString()} blocks`;
const NOBODY: MyPosition = { name: '', status: 'idle', live: undefined, last: undefined };
const STEVE: MyPosition = { name: 'Steve', status: 'online', live: { x: 3000, z: 0, world: 'overworld', at: 0 }, last: undefined };

describe('Nearby submenu', () => {
    test('counts the results within each radius of spawn when no player is named', () => {
        const rows = actions(menuDeps(NOBODY));
        expect(rows.slice(0, 5).map(row => [row.label, row.detail])).toEqual([
            ['250 blocks', '1'], ['500 blocks', '2'], [blocks(1000), '3'], [blocks(2000), '3'], [blocks(5000), '4'],
        ]);
        expect(rows[5]).toMatchObject({ label: 'Me', detail: 'type your player name', disabled: true });
    });

    test('measures from the named player and picks a radius from them', () => {
        const deps = menuDeps(STEVE);
        const rows = actions(deps);
        expect(rows[0]?.detail).toBe('1');
        expect(rows[5]).toMatchObject({ label: 'Me (Steve)', detail: 'live' });
        rows[1]?.accept();
        expect(deps.setNearby).toHaveBeenCalledWith({ radius: 500, origin: 'me' });
    });

    test('picking the active radius clears the filter; the origin rows keep the radius', () => {
        const deps = menuDeps(STEVE, { radius: 2000, origin: 'spawn' });
        const rows = actions(deps);
        expect(rows[3]?.current).toBe(true);
        rows[3]?.accept();
        expect(deps.setNearby).toHaveBeenLastCalledWith(undefined);
        rows[5]?.accept();
        expect(deps.setNearby).toHaveBeenLastCalledWith({ radius: 2000, origin: 'me' });
        expect(rows[6]).toMatchObject({ label: 'Spawn (0, 0)', current: true });
    });

    test('typed text becomes the player name to measure from', () => {
        const deps = menuDeps(NOBODY);
        const me = actions(deps, ' Alex ')[5];
        expect(me?.label).toBe('Me: Alex');
        me?.accept();
        expect(deps.setPlayerName).toHaveBeenCalledWith('Alex');
        expect(deps.setNearby).toHaveBeenCalledWith({ radius: 1000, origin: 'me' });
    });
});
