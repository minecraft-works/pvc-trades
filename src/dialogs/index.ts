/**
 * Dialog Modules
 * 
 * Re-exports all dialog-related functionality.
 * 
 * @module dialogs
 */

// Dialog utilities
export {
    openDialog,
    setupDialogBackdropClose} from './dialog-utilities.js';

// The trade details dialog is loaded on demand: import('./trade-details.js')

// Shop map helpers
export {
    createEdgeMarker,
    getWorldDisplayName,
    pickNamedRimMarkers,
    resolvePlayerLabelPositions,
    spreadAngles,
    updateEdgeMarker} from './shop-map-helpers.js';
