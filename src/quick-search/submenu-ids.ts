/**
 * IDs of the field menus' submenus, to open one from a pill or a hint. The
 * menus themselves load on demand (field-menu.ts), the pills do not.
 *
 * @module quick-search/submenu-ids
 */

/** ID of the shop submenu, e.g. to open it from a shop pill */
export const SHOP_SUBMENU_ID = 'shops';

/** ID of a field's Biomes submenu, e.g. to open it from a biome pill */
export const BIOME_SUBMENU_ID = 'biomes';

/** ID of the Exclude categories submenu, e.g. to open it from a "not Map Art" pill */
export const EXCLUDE_SUBMENU_ID = 'exclude';

/** ID of the Hidden shops & owners submenu, e.g. to open it from the empty-results hint */
export const HIDDEN_SUBMENU_ID = 'hidden';

/** ID of the Nearby submenu, e.g. to open it from its pill */
export const NEARBY_SUBMENU_ID = 'nearby';

/** ID of the Price change submenu, e.g. to open it from its pill */
export const PRICE_CHANGE_SUBMENU_ID = 'price-change';
