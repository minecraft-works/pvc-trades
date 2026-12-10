/**
 * Navigation State Store
 * 
 * Live navigation state that outlives the map: whether navigation runs, the
 * player and their position, route progress, and the view preferences, with
 * the persisted parts in localStorage. The runtime objects of an open
 * navigation map (Leaflet layers, the frame loop, player polling) live in
 * `navigation/nav-state.ts`.
 * 
 * @module stores/navigation-store
 */

import * as v from 'valibot';

import { STORAGE_KEYS, WORLDS } from '../constants.js';
import type { NavigationMode, NavigationProgress, RouteStop, ViewWorldMode } from '../types.js';

// ============================================================================
// Types
// ============================================================================

/** Player position from the live player feed */
export interface PlayerPosition {
    x: number;
    y: number;
    z: number;
    world: string;
    yaw?: number | undefined;
}

// ============================================================================
// Navigation Store
// ============================================================================

/**
 * Centralized store for live navigation state.
 * 
 * Manages:
 * - Navigation active/inactive state
 * - Follow vs manual mode
 * - Player position tracking
 * - Route progress
 * - View world and its mode
 * 
 * @example
 * ```typescript
 * navigationStore.start('PlayerName');
 * navigationStore.setRoute(optimizedRoute);
 * navigationStore.markStopComplete('shop-key');
 * navigationStore.stop();
 * ```
 */
class NavigationStore {
    // Serializable state
    private _isActive = false;
    private _mode: NavigationMode = 'follow';
    private _playerName = '';
    private _playerPosition: PlayerPosition | undefined;
    private _progress: NavigationProgress = {
        completedKeys: new Set(),
        currentIndex: 0
    };
    private _route: RouteStop[] = [];
    private _worldRoute: RouteStop[] = [];
    private _progressListeners: (() => void)[] = [];

    // View world state (which world's tiles/coords are displayed)
    private _viewWorld: string = WORLDS.OVERWORLD;
    private _viewWorldMode: ViewWorldMode = 'auto';

    // ========================================================================
    // Getters (read-only access)
    // ========================================================================

    get isActive(): boolean {
        return this._isActive;
    }

    get mode(): NavigationMode {
        return this._mode;
    }

    get playerName(): string {
        return this._playerName;
    }

    get playerPosition(): PlayerPosition | undefined {
        return this._playerPosition;
    }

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
     * Get the current view world (which world's tiles/coords are displayed)
     * @returns The world identifier currently displayed on the map
     */
    get viewWorld(): string {
        return this._viewWorld;
    }

    /**
     * Get the current view world mode (auto-switch vs manual)
     * @returns The active view world mode
     */
    get viewWorldMode(): ViewWorldMode {
        return this._viewWorldMode;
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

    // ========================================================================
    // State Mutations
    // ========================================================================

    /**
     * Start navigation session
     * @param playerName - Player name to begin navigation for
     */
    start(playerName: string): void {
        this._isActive = true;
        this._playerName = playerName;
        this._mode = 'follow'; // Always start in follow mode
        this.savePlayerName();
    }

    /**
     * Stop navigation session
     */
    stop(): void {
        this._isActive = false;
    }

    /**
     * Toggle between follow and manual modes
     * @returns The new navigation mode after toggle
     */
    toggleMode(): NavigationMode {
        this._mode = this._mode === 'follow' ? 'manual' : 'follow';
        this.saveMode();
        return this._mode;
    }

    /**
     * Set navigation mode directly
     * @param mode - Navigation mode to set
     */
    setMode(mode: NavigationMode): void {
        this._mode = mode;
        this.saveMode();
    }

    /**
     * Set the view world (which world's tiles/coords are displayed)
     * @param world - World identifier to display
     */
    setViewWorld(world: string): void {
        this._viewWorld = world;
        this.saveViewWorld();
    }

    /**
     * Toggle between auto and manual view world modes.
     * @returns The new view world mode after toggle
     */
    toggleViewWorldMode(): ViewWorldMode {
        this._viewWorldMode = this._viewWorldMode === 'auto' ? 'manual' : 'auto';
        this.saveViewWorldMode();
        return this._viewWorldMode;
    }

    /**
     * Set view world mode directly
     * @param mode - View world mode to set
     */
    setViewWorldMode(mode: ViewWorldMode): void {
        this._viewWorldMode = mode;
        this.saveViewWorldMode();
    }

    /**
     * Update player position
     * @param position - New player position, or undefined to clear
     */
    setPlayerPosition(position: PlayerPosition | undefined): void {
        this._playerPosition = position;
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

    // ========================================================================
    // Persistence
    // ========================================================================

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

    /** Schema for validating persisted navigation progress */
    private static readonly NavProgressSchema = v.object({
        completedKeys: v.array(v.string()),
        currentIndex: v.number()
    });

    /**
     * Load progress from localStorage
     */
    loadProgress(): void {
        try {
            const stored = localStorage.getItem(STORAGE_KEYS.NAV_PROGRESS);
            if (stored) {
                const parsed = v.safeParse(NavigationStore.NavProgressSchema, JSON.parse(stored));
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
     * Save player name to localStorage
     */
    savePlayerName(): void {
        try {
            localStorage.setItem(STORAGE_KEYS.NAV_PLAYER, this._playerName);
        } catch {
            // Storage unavailable
        }
    }

    /**
     * Load player name from localStorage
     * @returns Stored player name, or empty string if none
     */
    loadPlayerName(): string {
        try {
            return localStorage.getItem(STORAGE_KEYS.NAV_PLAYER) ?? '';
        } catch {
            return '';
        }
    }

    /**
     * Save navigation mode to localStorage
     */
    saveMode(): void {
        try {
            localStorage.setItem(STORAGE_KEYS.NAV_MODE, this._mode);
        } catch {
            // Storage unavailable
        }
    }

    /**
     * Load navigation mode from localStorage
     * @returns Loaded (or default) navigation mode
     */
    loadMode(): NavigationMode {
        try {
            const stored = localStorage.getItem(STORAGE_KEYS.NAV_MODE);
            if (stored === 'follow' || stored === 'manual') {
                this._mode = stored;
            }
        } catch {
            // Invalid data - use default
        }
        return this._mode;
    }

    /**
     * Save view world to localStorage
     */
    saveViewWorld(): void {
        try {
            localStorage.setItem(STORAGE_KEYS.NAV_VIEW_WORLD, this._viewWorld);
        } catch {
            // Storage unavailable
        }
    }

    /**
     * Load view world from localStorage
     * @returns Loaded (or default) view world identifier
     */
    loadViewWorld(): string {
        try {
            const stored = localStorage.getItem(STORAGE_KEYS.NAV_VIEW_WORLD);
            if (stored === WORLDS.OVERWORLD || stored === WORLDS.NETHER) {
                this._viewWorld = stored;
            }
        } catch {
            // Invalid data - use default
        }
        return this._viewWorld;
    }

    /**
     * Save view world mode to localStorage
     */
    saveViewWorldMode(): void {
        try {
            localStorage.setItem(STORAGE_KEYS.NAV_VIEW_WORLD_MODE, this._viewWorldMode);
        } catch {
            // Storage unavailable
        }
    }

    /**
     * Load view world mode from localStorage
     * @returns Loaded (or default) view world mode
     */
    loadViewWorldMode(): ViewWorldMode {
        try {
            const stored = localStorage.getItem(STORAGE_KEYS.NAV_VIEW_WORLD_MODE);
            if (stored === 'auto' || stored === 'manual') {
                this._viewWorldMode = stored;
            }
        } catch {
            // Invalid data - use default
        }
        return this._viewWorldMode;
    }

    /**
     * Restore the saved view. The world is only restored in manual mode: in
     * auto mode it follows the player, and a stale one would show the wrong
     * world until the first position arrives.
     */
    loadView(): void {
        if (this.loadViewWorldMode() === 'manual') {
            this.loadViewWorld();
        }
    }

    // ========================================================================
    // Testing Support
    // ========================================================================

    /**
     * Reset store to initial state (for testing)
     * @internal
     */
    _reset(): void {
        this.stop();
        this._mode = 'follow';
        this._playerName = '';
        this._playerPosition = undefined;
        this._progress = { completedKeys: new Set(), currentIndex: 0 };
        this._route = [];
        this._worldRoute = [];
        this._viewWorld = WORLDS.OVERWORLD;
        this._viewWorldMode = 'auto';
    }
}

/** Singleton navigation store instance */
export const navigationStore = new NavigationStore();
