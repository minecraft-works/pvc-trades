/**
 * The lazy chunk of the search fields' menus (ADR-021): the menu itself
 * (autocomplete.ts with its view, keys and picks) and the backdrop that
 * tells when a menu opens, loaded together by app/quick-search-setup.ts;
 * and, as the search card's own lazy code, how the card follows the scroll on a
 * phone (rendering/top-bar-view.ts), started as the chunk arrives: no code
 * in the initial bundle waits for it.
 *
 * @module app/search-menu-lazy
 */

import { followTopBar } from '../rendering/top-bar-view.js';

export { createAutocomplete } from '../quick-search/autocomplete.js';
export { onMenuVisibilityChange } from '../quick-search/menu-backdrop.js';

followTopBar();
