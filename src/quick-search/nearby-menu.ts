/**
 * The Nearby submenu of the Buying field (ADR-043): only shops within 250
 * to 5k blocks, each radius with the number of results it would show for
 * the current search, measured from the player ("me", the name entered for
 * live navigation) or from spawn. Without a name, the text typed in the
 * submenu becomes the name. Its rows load on demand (ADR-021) behind the
 * Nearby row of the field menu (filter-menu.ts), which opens it from its row
 * under Filters or from its pill.
 *
 * @module quick-search/nearby-menu
 */

import { NEARBY } from '../constants/thresholds.js';
import {
    distanceFrom, type DistanceOrigin, formatRadius, isEndWorld, type MyPosition, type NearbyFilter, type NearbyOrigin,
} from '../search/nearby.js';
import { resolveDistanceOrigin } from '../search/nearby-origin.js';
import type { SearchScope } from '../search/scope.js';
import type { FilterResult } from '../search/trade-filter.js';
import type { Trade } from '../types.js';
import type { ActionSuggestion, MenuEntry, Submenu } from './menu-model.js';

/** Dependencies from the field menu */
export interface NearbyMenuDeps {
    getTrades: () => readonly Trade[];
    getScope: () => SearchScope;
    /** The current search without the Nearby filter */
    createSearchMatcher: () => (trade: Trade) => FilterResult | undefined;
    setNearby: (nearby: NearbyFilter | undefined) => void;
    /** What is known about the player's position (the position store) */
    getMyPosition: () => MyPosition;
    /** Save the player name for live navigation and Nearby */
    setPlayerName: (name: string) => void;
}

/**
 * How many results each radius would show with the current search. Best per
 * item keeps one trade per item name, so then item names are counted.
 * @param deps - Trades and search
 * @param origin - Where the distances are measured from
 * @returns Result count per radius
 */
function countRadii(deps: NearbyMenuDeps, origin: DistanceOrigin): ReadonlyMap<number, number> {
    const match = deps.createSearchMatcher();
    const perItem = deps.getScope().filters.bestPerItem;
    const found = new Map<number, Set<string>>(NEARBY.RADII.map(radius => [radius, new Set<string>()]));
    for (const [index, trade] of deps.getTrades().entries()) {
        const result = match(trade);
        // End shops are never nearby (search/nearby.ts)
        if (!result || isEndWorld(trade.world)) { continue; }
        const key = perItem ? result.displayName.toLowerCase() : String(index);
        const distance = distanceFrom(origin, trade);
        for (const [radius, keys] of found) {
            if (distance <= radius) { keys.add(key); }
        }
    }
    return new Map([...found].map(([radius, keys]) => [radius, keys.size]));
}

/**
 * The state of "me" in a few words, for the Me row
 * @param me - What is known about the player
 * @returns E.g. "live", "offline, last seen" or ""
 */
function describeMe(me: MyPosition): string {
    if (me.status === 'online') { return 'live'; }
    if (me.status === 'in-end') { return me.last ? 'in the End, last seen' : 'in the End'; }
    if (me.status === 'offline') { return me.last ? 'offline, last seen' : 'not online'; }
    return me.last ? 'last seen' : '';
}

/**
 * Create the submenu
 * @param deps - Field menu callbacks
 * @returns The submenu
 */
export function createNearbySubmenu(deps: NearbyMenuDeps): Submenu {
    function radiusAction(radius: number, count: number, origin: NearbyOrigin): MenuEntry {
        const current = deps.getScope().nearby?.radius === radius;
        const action: ActionSuggestion = {
            current,
            label: `${radius.toLocaleString()} blocks`,
            detail: count.toLocaleString(),
            spokenDetail: `${count.toLocaleString()} trade${count === 1 ? '' : 's'}`,
            actionLabel: `Only shops within ${formatRadius(radius)} blocks of ${origin === 'me' ? 'you' : 'spawn'}`,
            tone: 'how',
            empty: count === 0,
            accept: () => { deps.setNearby(current ? undefined : { radius, origin }); },
        };
        return { kind: 'action', action };
    }

    /**
     * The Me row: the named player, or the typed text as the name to use
     * @param typed - Text typed in the submenu
     * @param radius - Radius it keeps or starts with
     * @returns Menu row
     */
    function meAction(typed: string, radius: number): MenuEntry {
        const me = deps.getMyPosition();
        const name = typed.trim();
        const current = !name && deps.getScope().nearby?.origin === 'me';
        let action: ActionSuggestion;
        if (name) {
            action = {
                label: `Me: ${name}`, detail: 'save as my player name', actionLabel: 'Measure from this player', tone: 'how',
                accept: () => {
                    deps.setPlayerName(name);
                    deps.setNearby({ radius, origin: 'me' });
                },
            };
        } else if (me.name) {
            action = {
                current, label: `Me (${me.name})`, detail: describeMe(me), actionLabel: 'Measure from your position', tone: 'how',
                accept: () => { deps.setNearby({ radius, origin: 'me' }); },
            };
        } else {
            action = { label: 'Me', detail: 'type your player name', actionLabel: 'Measure from your position', tone: 'how', disabled: true, accept: () => { /* needs a name */ } };
        }
        return { kind: 'action', action };
    }

    function spawnAction(radius: number): MenuEntry {
        const current = deps.getScope().nearby?.origin === 'spawn';
        const action: ActionSuggestion = {
            current, label: 'Spawn (0, 0)', detail: '', actionLabel: 'Measure from spawn', tone: 'how',
            accept: () => { deps.setNearby({ radius, origin: 'spawn' }); },
        };
        return { kind: 'action', action };
    }

    return {
        id: 'nearby',
        title: 'Nearby',
        layout: 'list',
        getEntries: (query) => {
            const { nearby } = deps.getScope();
            const me = deps.getMyPosition();
            const radius = nearby?.radius ?? NEARBY.DEFAULT_RADIUS;
            const origin: NearbyOrigin = nearby?.origin ?? (me.name ? 'me' : 'spawn');
            const resolved = resolveDistanceOrigin({ radius, origin }, me);
            const counts = countRadii(deps, resolved);
            return [
                { kind: 'heading', label: 'Within' },
                ...NEARBY.RADII.map(option => radiusAction(option, counts.get(option) ?? 0, origin)),
                { kind: 'heading', label: 'Measure from' },
                meAction(query, radius),
                spawnAction(radius),
            ];
        },
    };
}
