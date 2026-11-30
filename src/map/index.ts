/**
 * Map Module Barrel Export
 * 
 * Exposes the shop map dialog handler. Other map code is imported from the
 * module that defines it.
 * 
 * @module map
 */

// Shop Map Dialog
export type {
    ShopMapDialogHandler
} from './shop-map-dialog.js';
export {
    createShopMapDialogHandler
} from './shop-map-dialog.js';
