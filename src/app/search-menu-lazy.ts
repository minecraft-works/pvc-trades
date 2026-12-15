/**
 * The lazy chunk of the search fields' menus (ADR-021): the menu itself
 * (autocomplete.ts with its view, keys and picks) and the backdrop that
 * tells when a menu opens, loaded together by app/quick-search-setup.ts.
 *
 * @module app/search-menu-lazy
 */

export { createAutocomplete } from '../quick-search/autocomplete.js';
export { onMenuVisibilityChange } from '../quick-search/menu-backdrop.js';
