/**
 * Unit tests for NavigationStore
 * 
 * @module stores/navigation-store.test
 */

import { afterEach,beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { navigationStore, type PlayerPosition } from './navigation-store.js';

// Mock localStorage
const localStorageMock = (() => {
    let store: Record<string, string> = {};
    return {
        getItem: vi.fn((key: string) => store[key] ?? null),
        setItem: vi.fn((key: string, value: string) => {
            store[key] = value;
        }),
        removeItem: vi.fn((key: string) => {
            delete store[key];
        }),
        clear: vi.fn(() => {
            store = {};
        }),
        // Helper for tests to set values
        _setStore: (newStore: Record<string, string>) => {
            store = newStore;
        },
        _getStore: () => store,
    };
})();

vi.stubGlobal('localStorage', localStorageMock);

describe('NavigationStore', () => {
    beforeEach(() => {
        navigationStore._reset();
        localStorageMock.clear();
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    // ========================================================================
    // Initial State
    // ========================================================================

    describe('initial state', () => {
        test('isActive is false', () => {
            expect(navigationStore.isActive).toBe(false);
        });

        test('mode is follow', () => {
            expect(navigationStore.mode).toBe('follow');
        });

        test('playerName is empty', () => {
            expect(navigationStore.playerName).toBe('');
        });

        test('playerPosition is undefined', () => {
            expect(navigationStore.playerPosition).toBeUndefined();
        });
    });

    // ========================================================================
    // Start/Stop
    // ========================================================================

    describe('start', () => {
        test('sets isActive to true', () => {
            navigationStore.start('TestPlayer');
            expect(navigationStore.isActive).toBe(true);
        });

        test('sets playerName', () => {
            navigationStore.start('TestPlayer');
            expect(navigationStore.playerName).toBe('TestPlayer');
        });

        test('saves player name to localStorage', () => {
            navigationStore.start('TestPlayer');
            expect(localStorageMock.setItem).toHaveBeenCalledWith(
                STORAGE_KEYS.NAV_PLAYER,
                'TestPlayer'
            );
        });

        test('resets mode to follow even if previously manual', () => {
            navigationStore.setMode('manual');
            expect(navigationStore.mode).toBe('manual');
            
            navigationStore.start('TestPlayer');
            expect(navigationStore.mode).toBe('follow');
        });
    });

    describe('stop', () => {
        test('sets isActive to false', () => {
            navigationStore.start('TestPlayer');
            navigationStore.stop();
            expect(navigationStore.isActive).toBe(false);
        });

    });

    // ========================================================================
    // Mode Management
    // ========================================================================

    describe('toggleMode', () => {
        test('toggles from follow to manual', () => {
            expect(navigationStore.mode).toBe('follow');
            const result = navigationStore.toggleMode();
            expect(result).toBe('manual');
            expect(navigationStore.mode).toBe('manual');
        });

        test('toggles from manual to follow', () => {
            navigationStore.setMode('manual');
            const result = navigationStore.toggleMode();
            expect(result).toBe('follow');
            expect(navigationStore.mode).toBe('follow');
        });

        test('saves mode to localStorage', () => {
            navigationStore.toggleMode();
            expect(localStorageMock.setItem).toHaveBeenCalledWith(
                STORAGE_KEYS.NAV_MODE,
                'manual'
            );
        });
    });

    describe('setMode', () => {
        test('sets mode to manual', () => {
            navigationStore.setMode('manual');
            expect(navigationStore.mode).toBe('manual');
        });

        test('sets mode to follow', () => {
            navigationStore.setMode('manual');
            navigationStore.setMode('follow');
            expect(navigationStore.mode).toBe('follow');
        });

        test('saves mode to localStorage', () => {
            navigationStore.setMode('manual');
            expect(localStorageMock.setItem).toHaveBeenCalledWith(
                STORAGE_KEYS.NAV_MODE,
                'manual'
            );
        });
    });

    describe('loadMode', () => {
        test('loads follow mode from localStorage', () => {
            localStorageMock._setStore({ [STORAGE_KEYS.NAV_MODE]: 'follow' });
            const result = navigationStore.loadMode();
            expect(result).toBe('follow');
            expect(navigationStore.mode).toBe('follow');
        });

        test('loads manual mode from localStorage', () => {
            localStorageMock._setStore({ [STORAGE_KEYS.NAV_MODE]: 'manual' });
            const result = navigationStore.loadMode();
            expect(result).toBe('manual');
            expect(navigationStore.mode).toBe('manual');
        });

        test('returns default mode when localStorage is empty', () => {
            const result = navigationStore.loadMode();
            expect(result).toBe('follow');
        });

        test('ignores invalid mode values', () => {
            localStorageMock._setStore({ [STORAGE_KEYS.NAV_MODE]: 'invalid' });
            const result = navigationStore.loadMode();
            expect(result).toBe('follow');
        });
    });

    describe('loadView', () => {
        test('restores a manual view of the nether', () => {
            localStorageMock._setStore({ [STORAGE_KEYS.NAV_VIEW_WORLD_MODE]: 'manual', [STORAGE_KEYS.NAV_VIEW_WORLD]: 'the_nether' });
            navigationStore.loadView();
            expect(navigationStore.viewWorldMode).toBe('manual');
            expect(navigationStore.viewWorld).toBe('the_nether');
        });

        test('leaves the world to the player in auto mode', () => {
            localStorageMock._setStore({ [STORAGE_KEYS.NAV_VIEW_WORLD_MODE]: 'auto', [STORAGE_KEYS.NAV_VIEW_WORLD]: 'the_nether' });
            navigationStore.loadView();
            expect(navigationStore.viewWorldMode).toBe('auto');
            expect(navigationStore.viewWorld).toBe('overworld');
        });

        test('ignores values that are not a mode or a world', () => {
            localStorageMock._setStore({ [STORAGE_KEYS.NAV_VIEW_WORLD_MODE]: 'manual', [STORAGE_KEYS.NAV_VIEW_WORLD]: 'the_void' });
            navigationStore.loadView();
            expect(navigationStore.viewWorldMode).toBe('manual');
            expect(navigationStore.viewWorld).toBe('overworld');
        });

        test('keeps the defaults without a saved view', () => {
            navigationStore.loadView();
            expect(navigationStore.viewWorldMode).toBe('auto');
            expect(navigationStore.viewWorld).toBe('overworld');
        });
    });

    // ========================================================================
    // Player Position
    // ========================================================================

    describe('setPlayerPosition', () => {
        test('sets player position', () => {
            const position: PlayerPosition = { x: 100, y: 64, z: 200, world: 'world' };
            navigationStore.setPlayerPosition(position);
            expect(navigationStore.playerPosition).toEqual(position);
        });

        test('can set position with yaw', () => {
            const position: PlayerPosition = { x: 100, y: 64, z: 200, world: 'world', yaw: 90 };
            navigationStore.setPlayerPosition(position);
            expect(navigationStore.playerPosition?.yaw).toBe(90);
        });

        test('can clear position with undefined', () => {
            navigationStore.setPlayerPosition({ x: 100, y: 64, z: 200, world: 'world' });
            navigationStore.setPlayerPosition(undefined);
            expect(navigationStore.playerPosition).toBeUndefined();
        });
    });

    describe('loadPlayerName', () => {
        test('returns stored player name', () => {
            localStorageMock._setStore({ [STORAGE_KEYS.NAV_PLAYER]: 'SavedPlayer' });
            const result = navigationStore.loadPlayerName();
            expect(result).toBe('SavedPlayer');
        });

        test('returns empty string when not stored', () => {
            const result = navigationStore.loadPlayerName();
            expect(result).toBe('');
        });
    });

    // ========================================================================
    // Reset
    // ========================================================================

    describe('_reset', () => {
        test('resets all state to initial values', () => {
            // Set up various state
            navigationStore.start('TestPlayer');
            navigationStore.setMode('manual');
            navigationStore.setPlayerPosition({ x: 100, y: 64, z: 200, world: 'world' });

            // Reset
            navigationStore._reset();

            // Verify all state is reset
            expect(navigationStore.isActive).toBe(false);
            expect(navigationStore.playerName).toBe('');
            expect(navigationStore.playerPosition).toBeUndefined();
            expect(navigationStore.mode).toBe('follow');
        });
    });
});
