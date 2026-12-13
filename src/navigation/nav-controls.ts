/**
 * Navigation map controls: follow vs manual mode, and which world the map
 * shows (follow the player's world automatically, or a fixed one).
 *
 * @module navigation/nav-controls
 */

import { WORLDS } from '../constants/game.js';
import { SELECTORS } from '../constants/selectors.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import type { RouteStop } from '../routing/route-stop.js';
import type { NavState } from './nav-state.js';

/** Dependencies of {@link createNavControls} */
export interface NavControlsDeps {
    navigationStore: {
        isActive: boolean;
        mode: 'follow' | 'manual';
        viewWorld: string;
        viewWorldMode: 'auto' | 'manual';
        setMode: (mode: 'follow' | 'manual') => void;
        setViewWorld: (world: string) => void;
        toggleViewWorldMode: () => 'auto' | 'manual';
    };
    navMapHandler: { initNavigationMapDialog: (route: RouteStop[]) => void };
    navUpdatesHandler: { centerMapOnPlayer: () => void };
}

/** Public API */
export interface NavControls {
    switchToManualMode: () => void;
    switchToFollowMode: () => void;
    toggleFollowMode: () => void;
    /** Show the follow mode on its buttons */
    renderFollowMode: () => void;
    /** Show the view mode and world on their buttons */
    renderViewWorldButtons: () => void;
    toggleViewWorldMode: () => void;
    toggleViewWorld: () => void;
}

/**
 * Show the follow mode on the follow toggle and the recenter buttons
 * @param mode - Navigation mode: 'follow' for auto-center, 'manual' for user-controlled
 */
function renderFollowMode(mode: 'follow' | 'manual'): void {
    for (const recenter of document.querySelectorAll(`${SELECTORS.RECENTER_MAP}, #nav-dialog-recenter`)) {
        recenter.classList.toggle('hidden', mode === 'follow');
    }
    const toggleButton = document.querySelector<HTMLButtonElement>('#nav-follow-toggle');
    if (!toggleButton) { return; }
    toggleButton.dataset['mode'] = mode;
    toggleButton.title = mode === 'follow' ? 'Auto-follow enabled' : 'Auto-follow disabled (click to re-center)';
}

/**
 * Create the navigation map controls.
 * @param state - Shared navigation state
 * @param deps - Navigation store and map handlers
 * @returns Control functions
 */
export function createNavControls(state: NavState, deps: NavControlsDeps): NavControls {
    const { navigationStore } = deps;

    function switchToManualMode(): void {
        if (!navigationStore.isActive) { return; }
        navigationStore.setMode('manual');
        renderFollowMode('manual');
    }

    function switchToFollowMode(): void {
        navigationStore.setMode('follow');
        renderFollowMode('follow');
        deps.navUpdatesHandler.centerMapOnPlayer();
    }

    function renderViewWorldButtons(): void {
        const mode = navigationStore.viewWorldMode;
        const world = navigationStore.viewWorld;
        const viewModeButton = document.querySelector<HTMLButtonElement>(SELECTORS.NAV_VIEW_MODE_TOGGLE);
        if (viewModeButton) {
            viewModeButton.dataset['mode'] = mode;
            viewModeButton.title = mode === 'auto' ? 'Auto (follows player world)' : 'Manual (fixed world view)';
        }

        const worldToggleButton = document.querySelector<HTMLButtonElement>(SELECTORS.NAV_WORLD_TOGGLE);
        if (worldToggleButton) {
            const isOverworld = world === WORLDS.OVERWORLD;
            const worldName = isOverworld ? 'Overworld' : 'Nether';
            worldToggleButton.dataset['world'] = world;
            worldToggleButton.disabled = mode === 'auto';
            worldToggleButton.title = mode === 'auto' ? 'World toggle disabled in auto mode' : `Viewing: ${worldName}`;
            replaceContent(worldToggleButton, icon(isOverworld ? 'globe' : 'flame'));
        }
    }

    function toggleViewWorld(): void {
        if (navigationStore.viewWorldMode === 'auto') { return; }

        navigationStore.setViewWorld(navigationStore.viewWorld === WORLDS.OVERWORLD ? WORLDS.NETHER : WORLDS.OVERWORLD);
        renderViewWorldButtons();

        if (state.map && state.mapWorld !== navigationStore.viewWorld) {
            deps.navMapHandler.initNavigationMapDialog(state.currentWorldRoute);
            if (navigationStore.mode === 'follow') {
                deps.navUpdatesHandler.centerMapOnPlayer();
            }
        }
    }

    return {
        switchToManualMode,
        switchToFollowMode,
        renderViewWorldButtons,
        toggleViewWorld,
        toggleFollowMode() {
            if (navigationStore.mode === 'follow') { switchToManualMode(); } else { switchToFollowMode(); }
        },
        renderFollowMode: () => { renderFollowMode(navigationStore.mode); },
        toggleViewWorldMode() {
            navigationStore.toggleViewWorldMode();
            renderViewWorldButtons();
        },
    };
}
