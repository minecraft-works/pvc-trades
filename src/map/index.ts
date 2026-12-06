/**
 * Map Module Barrel Export
 * 
 * Exposes the shop map dialog handler (loaded on demand through
 * app/maps-lazy.ts). Other map code is imported from the module that
 * defines it.
 * 
 * @module map
 */

// Shop Map Dialog
export {
    createShopMapDialogHandler
} from './shop-map-dialog.js';
