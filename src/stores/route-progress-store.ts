/**
 * Route Progress Store
 *
 * How far the player is along the cart's route: the stops collected and the
 * current stop, persisted in localStorage and synced between the player's
 * devices (ADR-045), and the route the progress counts in. Whether
 * navigation runs and how its map looks are in navigation-store.ts.
 *
 * @module stores/route-progress-store
 */

import * as v from 'valibot';

import { STORAGE_KEYS } from '../constants.js';
import type { NavigationProgress, RouteStop } from '../types.js';

/** Schema for validating persisted navigation progress */
const NavProgressSchema = v.object({
    completedKeys: v.array(v.string()),
    currentIndex: v.number()
});

/**
 * Store for the progress along the route.
 *
 * @example
 * ```typescript
 * routeProgressStore.loadProgress();
 * routeProgressStore.markStopComplete('shop-key');
 * routeProgressStore.resetProgress();
 * ```
 */
class RouteProgressStore {
    private _progress: NavigationProgress = {
        completedKeys: new Set(),
        currentIndex: 0
    };
    private _route: RouteStop[] = [];
    private _worldRoute: RouteStop[] = [];
    private readonly _progressListeners: (() => void)[] = [];

    get progress(): NavigationProgress {
        return this._progress;
    }

    get route(): RouteStop[] {
        return this._route;
    }

    get worldRoute(): RouteStop[] {
        return this._worldRoute;
    }

    /**
     * Get the current stop (next destination)
     * @returns The current route stop, or undefined if no route active
     */
    get currentStop(): RouteStop | undefined {
        return this._worldRoute[this._progress.currentIndex];
    }

    /**
     * Get remaining stops count
     * @returns Number of unvisited stops remaining in the world route
     */
    get remainingStops(): number {
        return this._worldRoute.length - this._progress.currentIndex;
    }

    /**
     * Set the full route
     * @param route - Complete ordered route stops
     */
    setRoute(route: RouteStop[]): void {
        this._route = route;
    }

    /**
     * Set world-filtered route
     * @param worldRoute - World-filtered subset of route stops
     */
    setWorldRoute(worldRoute: RouteStop[]): void {
        this._worldRoute = worldRoute;
    }

    /**
     * Mark a stop as complete
     * @param key - Shop key to mark as completed
     */
    markStopComplete(key: string): void {
        this._progress.completedKeys.add(key);
        this.saveProgress();
    }

    /**
     * Unmark a stop as complete
     * @param key - Shop key to remove from completed set
     */
    unmarkStopComplete(key: string): void {
        this._progress.completedKeys.delete(key);
        this.saveProgress();
    }

    /**
     * Sync progress with validated keys and index
     * Used when cart changes to remove invalid completed keys
     * @param validCompletedKeys - Validated set of completed stop keys
     * @param currentIndex - Current stop index after sync
     */
    syncProgress(validCompletedKeys: Set<string>, currentIndex: number): void {
        this._progress = {
            completedKeys: validCompletedKeys,
            currentIndex
        };
        this.saveProgress();
    }

    /**
     * Advance to next stop
     */
    advanceToNextStop(): void {
        if (this._progress.currentIndex < this._worldRoute.length - 1) {
            this._progress.currentIndex++;
            this.saveProgress();
        }
    }

    /**
     * Set current stop index directly
     * @param index - Target stop index to navigate to
     */
    setCurrentIndex(index: number): void {
        this._progress.currentIndex = Math.max(0, Math.min(index, this._worldRoute.length - 1));
        this.saveProgress();
    }

    /**
     * Reset progress (for new route)
     */
    resetProgress(): void {
        this._progress = {
            completedKeys: new Set(),
            currentIndex: 0
        };
        this.saveProgress();
    }

    /**
     * Save progress to localStorage, and tell the progress listeners
     */
    saveProgress(): void {
        try {
            const data = {
                completedKeys: [...this._progress.completedKeys],
                currentIndex: this._progress.currentIndex
            };
            localStorage.setItem(STORAGE_KEYS.NAV_PROGRESS, JSON.stringify(data));
        } catch {
            // Storage unavailable - ignore
        }
        for (const listener of this._progressListeners) { listener(); }
    }

    /**
     * Register a callback for changes of the progress (device sync, ADR-045)
     * @param listener - Called after every change of the completed stops or the current stop
     */
    onProgressChange(listener: () => void): void {
        this._progressListeners.push(listener);
    }

    /**
     * Load progress from localStorage
     */
    loadProgress(): void {
        try {
            const stored = localStorage.getItem(STORAGE_KEYS.NAV_PROGRESS);
            if (stored) {
                const parsed = v.safeParse(NavProgressSchema, JSON.parse(stored));
                if (parsed.success) {
                    this._progress = {
                        completedKeys: new Set(parsed.output.completedKeys),
                        currentIndex: parsed.output.currentIndex
                    };
                }
            }
        } catch {
            // Invalid data - use defaults
        }
    }

    /**
     * Reset store to initial state (for testing); keeps the listeners
     * @internal
     */
    _reset(): void {
        this._progress = { completedKeys: new Set(), currentIndex: 0 };
        this._route = [];
        this._worldRoute = [];
    }
}

/** Singleton route progress store instance */
export const routeProgressStore = new RouteProgressStore();
