/**
 * Favorites Popover Utilities
 *
 * Contains popover positioning, threshold controls, and state management
 * for the favorite star popover UI.
 *
 * @module favorites/favorites-popover
 */

import type { FavoritesStore } from '../stores/favorites-store.js';

/** CSS selector for the favorite popover */
export const FAVORITE_POPOVER_SELECTOR = '#favorite-popover';

/** Internal state for the favorites UI */
export interface FavoritesUIState {
    activePopoverItemName: string | undefined;
    /** Control that opened the popover, which gets the focus back on close */
    popoverTrigger: HTMLElement | undefined;
}

/**
 * Forget the open popover's item and return the focus to the control that opened it.
 * @param popover - The popover element, already closed
 * @param state - The favorites UI state
 */
function onPopoverClosed(popover: HTMLElement, state: FavoritesUIState): void {
    const trigger = state.popoverTrigger;
    state.activePopoverItemName = undefined;
    state.popoverTrigger = undefined;
    const focusLost = document.activeElement === document.body || popover.contains(document.activeElement);
    if (trigger?.isConnected && focusLost) {
        trigger.focus();
    }
}

/**
 * Keep the UI state in step with the popover when the browser closes it
 * (light dismiss, Escape), not only when the code does.
 * @param popover - The popover element
 * @param state - The favorites UI state
 */
export function bindPopoverClose(popover: HTMLElement, state: FavoritesUIState): void {
    popover.addEventListener('toggle', () => {
        if (!popover.matches(':popover-open')) {
            onPopoverClosed(popover, state);
        }
    });
}

/**
 * Close the favorite popover
 * @param _state - The favorites UI state, reset by the popover's close handler
 */
export function hidePopover(_state: FavoritesUIState): void {
    const popover = document.querySelector(FAVORITE_POPOVER_SELECTOR);
    if (popover instanceof HTMLElement && popover.matches(':popover-open')) {
        popover.hidePopover();
    }
}

/**
 * Position the popover near a button, show it and move the focus into it
 * @param popover - The popover element to position and show
 * @param button - The trigger button whose position determines popover placement
 * @param state - The favorites UI state, which remembers the trigger for focus return
 */
export function positionAndShowPopover(popover: HTMLElement, button: HTMLElement, state: FavoritesUIState): void {
    state.popoverTrigger = button;
    const rect = button.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
        popover.style.top = `${rect.bottom + 4}px`;
        popover.style.left = `${Math.max(8, rect.left - 100)}px`;
        popover.style.transform = 'none';
    } else {
        // Button not visible, center popover on screen
        popover.style.top = '50%';
        popover.style.left = '50%';
        popover.style.transform = 'translate(-50%, -50%)';
    }
    if (!popover.matches(':popover-open')) {
        popover.showPopover();
    }
    popover.querySelector<HTMLElement>('input[name="threshold-type"]:checked')?.focus();
}

/**
 * Update threshold radio buttons and input in popover
 * @param popover - The popover element containing the threshold controls
 * @param hasThreshold - Whether a threshold deviation filter is active
 * @param thresholdValue - The current threshold value (absolute, positive)
 */
function updatePopoverThresholdControls(
    popover: HTMLElement,
    hasThreshold: boolean,
    thresholdValue: number
): void {
    const anyPriceRadio = popover.querySelector('input[name="threshold-type"][value="any"]');
    const thresholdRadio = popover.querySelector('input[name="threshold-type"][value="threshold"]');
    const thresholdInput = popover.querySelector('#popover-threshold');

    const isValidRadioGroup =
        anyPriceRadio instanceof HTMLInputElement &&
        thresholdRadio instanceof HTMLInputElement &&
        thresholdInput instanceof HTMLInputElement;

    if (isValidRadioGroup) {
        anyPriceRadio.checked = !hasThreshold;
        thresholdRadio.checked = hasThreshold;
        thresholdInput.value = String(thresholdValue);
    }
}

/**
 * Update popover UI elements based on favorite settings
 * @param popover - The popover element to update
 * @param itemName - Name of the item being favorited
 * @param favoritesStore - Store containing the current favorites data
 */
export function updatePopoverUI(popover: HTMLElement, itemName: string, favoritesStore: FavoritesStore): void {
    // Update popover header
    const header = popover.querySelector('#popover-item-name');
    if (header) {
        header.textContent = itemName;
    }

    // Get current favorite settings
    const favorite = favoritesStore.get(itemName);
    const isFavorite = Boolean(favorite);
    const hasThreshold = favorite?.maxDeviation !== undefined;
    const thresholdValue = favorite?.maxDeviation === undefined ? 20 : Math.abs(favorite.maxDeviation);

    // Update radio buttons
    updatePopoverThresholdControls(popover, hasThreshold, thresholdValue);

    // Show/hide buttons based on whether it's already a favorite
    const removeButton = popover.querySelector('#popover-remove');
    const saveButton = popover.querySelector('#popover-save');
    if (removeButton && saveButton) {
        removeButton.classList.toggle('hidden', !isFavorite);
        saveButton.classList.toggle('hidden', isFavorite);
    }
}

/**
 * Read threshold value from popover form
 * @param popover - The popover element containing the threshold input
 * @returns Negative threshold value if threshold mode selected, or undefined for any price
 */
export function readThresholdFromPopover(popover: HTMLElement): number | undefined {
    const thresholdRadio = popover.querySelector('input[name="threshold-type"][value="threshold"]');
    const thresholdInput = popover.querySelector('#popover-threshold');

    if (thresholdRadio && thresholdRadio instanceof HTMLInputElement && thresholdRadio.checked &&
        thresholdInput && thresholdInput instanceof HTMLInputElement) {
        const value = Number.parseInt(thresholdInput.value, 10);
        return Number.isNaN(value) ? -20 : -Math.abs(value);
    }
    return undefined;
}
