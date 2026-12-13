/**
 * Nearby, loaded on demand (ADR-021, ADR-043): where "me" is (the position
 * store), following the player in the player feed while Nearby measures from
 * them (the tracker, loaded on its own with the feed), the words for the
 * origin and the Nearby submenu. app/nearby-setup.ts loads it when the scope
 * has a Nearby filter or a field menu opens.
 *
 * @module app/nearby-runtime
 */

import { SELECTORS } from '../constants/selectors.js';
import { NEARBY } from '../constants/thresholds.js';
import type { MyPositionTracker } from '../map/my-position-tracker.js';
import type { Submenu } from '../quick-search/menu-model.js';
import { createNearbySubmenu } from '../quick-search/nearby-menu.js';
import type { DistanceOrigin, NearbyDescription, NearbyFilter } from '../search/nearby.js';
import { describeDistanceColumn, describeNearby, resolveDistanceOrigin } from '../search/nearby-origin.js';
import type { FilterResult } from '../search/trade-filter.js';
import { getConfig, searchScopeStore } from '../stores/index.js';
import { myPositionStore } from '../stores/my-position-store.js';
import type { Trade } from '../types.js';
import { loadOnce } from './load-once.js';

const loadTracker = loadOnce(() => import('../map/my-position-tracker.js'));

/** What the runtime needs from the page */
export interface NearbyRuntimeDeps {
    readonly getTrades: () => readonly Trade[];
    /** The current search without the Nearby filter */
    readonly createSearchMatcher: () => (trade: Trade) => FilterResult | undefined;
    /** The origin, its words or the player's name changed */
    readonly onChange: () => void;
}

/** Public API */
export interface NearbyRuntime {
    /** Where the distances are measured from now */
    readonly getOrigin: () => DistanceOrigin;
    /** Pill text and tooltip of a Nearby filter */
    readonly describe: (nearby: NearbyFilter) => NearbyDescription;
    /** The Dist column's tooltip */
    readonly describeColumn: () => string;
    readonly submenu: Submenu;
}

/**
 * Start the player tracker while Nearby measures from a named player, and stop it otherwise
 * @returns Function that brings the tracker in line with the scope and the name
 */
function createTrackerSwitch(): () => void {
    let tracker: MyPositionTracker | undefined;
    let tracking = false;
    let name = myPositionStore.playerName;

    function start(): void {
        myPositionStore.setLocating();
        loadTracker().then(({ trackMyPosition }) => {
            if (!tracking || tracker) { return; }
            tracker = trackMyPosition(getConfig().squaremap.playerRefreshMs, {
                getName: () => myPositionStore.playerName,
                throttle: { updateMs: NEARBY.UPDATE_MS, minMoveBlocks: NEARBY.MIN_MOVE_BLOCKS },
                sink: {
                    online: (position) => { myPositionStore.setOnline(position); },
                    inEnd: () => { myPositionStore.setInEnd(); },
                    offline: () => { myPositionStore.setOffline(); },
                },
            });
        }).catch((error: unknown) => {
            console.warn('Failed to load the player position tracker:', error);
            // Measured from the last known position, or spawn; turning Nearby on again retries
            myPositionStore.setOffline();
        });
    }

    return () => {
        const currentName = myPositionStore.playerName;
        if (currentName !== name) {
            name = currentName;
            tracker?.nameChanged();
        }
        const wanted = searchScopeStore.get().nearby?.origin === 'me' && currentName !== '';
        if (wanted === tracking) { return; }
        tracking = wanted;
        if (wanted) {
            start();
            return;
        }
        tracker?.stop();
        tracker = undefined;
        myPositionStore.setIdle();
    };
}

/**
 * Set up Nearby's runtime
 * @param deps - Trades, search and change callback
 * @returns The runtime
 */
export function createNearbyRuntime(deps: NearbyRuntimeDeps): NearbyRuntime {
    const getOrigin = (): DistanceOrigin => resolveDistanceOrigin(searchScopeStore.get().nearby, myPositionStore.get());
    const nameInput = document.querySelector<HTMLInputElement>(SELECTORS.PLAYER_NAME_INPUT);

    const syncTracker = createTrackerSwitch();
    searchScopeStore.onChange(syncTracker);
    myPositionStore.onChange(() => {
        syncTracker();
        deps.onChange();
    });
    // The Route tab's name field saves the same name (app/cart-tabs.ts)
    nameInput?.addEventListener('input', () => { myPositionStore.setPlayerName(nameInput.value); });
    syncTracker();

    return {
        getOrigin,
        describe: nearby => describeNearby(nearby, getOrigin(), myPositionStore.playerName),
        describeColumn: () => describeDistanceColumn(getOrigin(), myPositionStore.playerName),
        submenu: createNearbySubmenu({
            getTrades: deps.getTrades,
            createSearchMatcher: deps.createSearchMatcher,
            getScope: () => searchScopeStore.get(),
            setNearby: (nearby) => { searchScopeStore.setNearby(nearby); },
            getMyPosition: () => myPositionStore.get(),
            setPlayerName: (name) => {
                myPositionStore.setPlayerName(name);
                if (nameInput) { nameInput.value = name; }
            },
        }),
    };
}
