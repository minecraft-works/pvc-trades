/**
 * Navigation State Store
 * 
 * Live navigation state that outlives the map: whether navigation runs, the
 * player and their position, and the view preferences, with the persisted
 * parts in localStorage. The progress along the route is in
 * route-progress-store.ts; the runtime objects of an open navigation map
 * (Leaflet layers, the frame loop, player polling) live in
 * `navigation/nav-state.ts`.
 * 
 * @module stores/navigation-store
 */

import { WORLDS } from '../constants/game.js';
import { STORAGE_KEYS } from '../constants/storage-keys.js';

export type NavigationMode = 'follow' | 'manual';

/** Controls whether the navigation map view auto-switches with player world transitions */
export type ViewWorldMode = 'auto' | 'manual';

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
 * - View world and its mode
 * 
 * @example
 * ```typescript
 * navigationStore.start('PlayerName');
 * navigationStore.setMode('manual');
 * navigationStore.stop();
 * ```
 */
class NavigationStore {
    // Serializable state
    private _isActive = false;
    private _mode: NavigationMode = 'follow';
    private _playerName = '';
    private _playerPosition: PlayerPosition | undefined;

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

    // ========================================================================
    // Persistence
    // ========================================================================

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
        this._viewWorld = WORLDS.OVERWORLD;
        this._viewWorldMode = 'auto';
    }
}

/** Singleton navigation store instance */
export const navigationStore = new NavigationStore();
