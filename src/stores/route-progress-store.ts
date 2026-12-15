/**
 * Route Progress Store
 *
 * How far the player is along the cart's route: the stops collected and the
 * current stop, persisted in localStorage and synced between the player's
 * devices (ADR-045). Whether navigation runs and how its map looks are in
 * navigation-store.ts.
 *
 * @module stores/route-progress-store
 */

import * as v from 'valibot';

import { STORAGE_KEYS } from '../constants/storage-keys.js';

export interface NavigationProgress {
    completedKeys: Set<string>;  // trade keys that are marked complete
    currentIndex: number;        // index of current stop in route
}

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
    private readonly _progressListeners: (() => void)[] = [];

    get progress(): NavigationProgress {
        return this._progress;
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
    }
}

/** Singleton route progress store instance */
export const routeProgressStore = new RouteProgressStore();
