/**
 * The Nearby filter's hooks in the first render (ADR-043): the distance
 * origin the search, the sort and the Dist column measure from, and the pill
 * words. Everything else (where "me" is, following the player, the submenu)
 * is in app/nearby-runtime.ts, loaded on demand (ADR-021) when the scope has
 * a Nearby filter or a field menu opens. Until then "me" counts as spawn
 * while the player is looked for.
 *
 * @module app/nearby-setup
 */

import type { Submenu } from '../quick-search/menu-model.js';
import { type DistanceOrigin, formatRadius, type NearbyDescription, type NearbyFilter, SPAWN_ORIGIN } from '../search/nearby.js';
import { searchScopeStore } from '../stores/index.js';
import type { App } from './app.js';
import { loadOnce } from './load-once.js';
import type { NearbyRuntime } from './nearby-runtime.js';

const loadRuntime = loadOnce(() => import('./nearby-runtime.js'));

/** "Me" before the runtime has looked for the player */
const LOCATING: DistanceOrigin = { ...SPAWN_ORIGIN, fallback: 'locating' };

let runtime: NearbyRuntime | undefined;
let startRuntime: (() => void) | undefined;

/**
 * Where the Nearby filter, the distance sort and the Dist column measure from now
 * @returns Spawn, or the player's live or last position while Nearby measures from them
 */
export function getDistanceOrigin(): DistanceOrigin {
    if (searchScopeStore.get().nearby?.origin !== 'me') { return SPAWN_ORIGIN; }
    return runtime?.getOrigin() ?? LOCATING;
}

/**
 * The Dist column's tooltip for the current origin
 * @returns Tooltip text, or undefined for the column's own (spawn)
 */
export function describeDistanceOrigin(): string | undefined {
    return searchScopeStore.get().nearby ? runtime?.describeColumn() : undefined;
}

/**
 * The pill text and tooltip of a Nearby filter
 * @param nearby - Nearby filter
 * @returns Label and title; plain words until the runtime has loaded
 */
export function describeNearbyFilter(nearby: NearbyFilter): NearbyDescription {
    return runtime?.describe(nearby) ?? { label: `${formatRadius(nearby.radius)} of ${nearby.origin}`, title: 'Nearby' };
}

/**
 * The Nearby submenu, once its code has loaded
 * @returns The submenu; undefined while it loads (the menus are redone after)
 */
export function getNearbySubmenu(): Submenu | undefined {
    loadNearby();
    return runtime?.submenu;
}

/** Load Nearby's runtime now (once), e.g. when a field menu opens */
export function loadNearby(): void {
    if (!runtime) { startRuntime?.(); }
}

/**
 * Load the runtime when Nearby is used, and tell the page when its origin changes
 * @param app - The app's handlers
 * @param onChange - The origin or its words changed (also once the runtime has loaded)
 */
export function setupNearby(app: App, onChange: () => void): void {
    startRuntime = () => {
        loadRuntime().then(({ createNearbyRuntime }) => {
            runtime ??= createNearbyRuntime({
                onChange,
                getTrades: () => app.dataLoader.getAllTrades(),
                createSearchMatcher: () => app.search.createSearchMatcher('nearby'),
            });
            onChange();
        }).catch((error: unknown) => { console.warn('Failed to load Nearby:', error); });
    };
    const loadWhenUsed = (): void => { if (searchScopeStore.get().nearby) { loadNearby(); } };
    searchScopeStore.onChange(loadWhenUsed);
    loadWhenUsed();
}
