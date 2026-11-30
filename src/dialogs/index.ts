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

// Trade details dialog
export { createTradeDetailsHandler } from './trade-details.js';

