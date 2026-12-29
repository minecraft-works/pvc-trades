/**
 * Global Test API Type Declarations
 * 
 * Declares the shape of globals exposed for E2E testing.
 * These globals are only defined at runtime, not in production.
 * 
 * @module test-globals
 */

import type { ToastOptions } from './rendering/toast-model.js';
import type { RouteStop } from './routing/route-stop.js';
import type { BookmarksStore } from './stores/bookmarks-store.js';
import type { CartStore } from './stores/cart-store.js';
import type { FavoritesStore } from './stores/favorites-store.js';

/** Leaflet map instance (nav map) */
type NavMap = L.Map | undefined;

/**
 * Test API globals exposed on globalThis for E2E testing.
 * These globals are only defined at runtime, not in production.
 */
declare global {
    // Dev server and `--mode e2e` builds only (ADR-003)
    var __navCurrentRoute: readonly RouteStop[];
    var __navCurrentWorldRoute: readonly RouteStop[];
    var __navMapWorld: string;
    var __navMapCenterTileX: number;
    var __navMapCenterTileZ: number;
    /** Last player position live navigation applied */
    var __currentPlayerPosition: { x: number; y: number; z: number; world: string } | undefined;
    /** Triggers a shop data refresh and returns count of new trades */
    var refreshShopData: () => Promise<number>;
    /** Shows a toast (`showToast` in rendering/toast.ts) */
    var __showToast: (options: ToastOptions) => void;
    /** How many times the flip alert compared the best flips (app/flip-alert-notifier.ts) */
    var __flipAlertChecks: number | undefined;
    /** How many times an alert played its sound (favorites/alert-sound.ts) */
    var __alertSounds: number | undefined;
    /** How many positions the game mod reported through device sync (sync/sync-service.ts) */
    var __reportedPositions: number | undefined;

    // Every build, also for inspection (AGENTS.md, Debugging)
    var __navMap: NavMap;
    var __leafletMap: L.Map | undefined;
    var __cartStore: CartStore;
    var __favoritesStore: FavoritesStore;
    var __bookmarksStore: BookmarksStore;
}

// Export the NavMap type for potential external use
export type { NavMap };
